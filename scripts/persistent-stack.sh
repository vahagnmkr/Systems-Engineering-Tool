#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="${ROOT_DIR}/.persistent"
RUNTIME_PID_FILE="${STATE_DIR}/agent-runtime.pid"
WEB_PID_FILE="${STATE_DIR}/web.pid"
WEB_DIST_FILE="${STATE_DIR}/web-dist-dir"
RUNTIME_LOG_FILE="${STATE_DIR}/agent-runtime.log"
WEB_LOG_FILE="${STATE_DIR}/web.log"

export DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@172.17.0.1:5434/se_platform_dev}"
export REDIS_URL="${REDIS_URL:-redis://172.17.0.1:6380}"
export S3_ENDPOINT="${S3_ENDPOINT:-http://172.17.0.1:9000}"
export S3_BUCKET="${S3_BUCKET:-se-platform-dev}"
export AGENT_RUNTIME_URL="${AGENT_RUNTIME_URL:-http://127.0.0.1:3001}"
export OPENAI_CODEX_ENCRYPTION_KEY="${OPENAI_CODEX_ENCRYPTION_KEY:-SE-Platform-32-Byte-Encrypt-Key!}"
export GOOGLE_GEMINI_CLIENT_ID="${GOOGLE_GEMINI_CLIENT_ID:-1030466658249-bb7gcqa9rt6ot5b9v4slvltdvkld9il5.apps.googleusercontent.com}"
export GOOGLE_GEMINI_CLIENT_SECRET="${GOOGLE_GEMINI_CLIENT_SECRET:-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}"
export GOOGLE_GEMINI_PROJECT_ID="${GOOGLE_GEMINI_PROJECT_ID:-seplatform}"
export GOOGLE_GEMINI_LOCATION="${GOOGLE_GEMINI_LOCATION:-us-central1}"
export ANALYSIS_JOB_CONCURRENCY="${ANALYSIS_JOB_CONCURRENCY:-8}"
export ANALYSIS_JOB_MIN_CONCURRENCY="${ANALYSIS_JOB_MIN_CONCURRENCY:-4}"
export ANALYSIS_JOB_MAX_CONCURRENCY="${ANALYSIS_JOB_MAX_CONCURRENCY:-8}"
export ANALYSIS_JOB_POLL_MS="${ANALYSIS_JOB_POLL_MS:-250}"
export ANALYSIS_JOB_TARGET_RUN_MS="${ANALYSIS_JOB_TARGET_RUN_MS:-4000}"
export ANALYSIS_JOB_BACKOFF_RUN_MS="${ANALYSIS_JOB_BACKOFF_RUN_MS:-7000}"
export ANALYSIS_JOB_ADAPTIVE_WINDOW="${ANALYSIS_JOB_ADAPTIVE_WINDOW:-12}"

RUNTIME_PORT="${AGENT_RUNTIME_PORT:-3001}"
WEB_PORT="${WEB_PORT:-3002}"
WEB_BASE_PATH="${WEB_BASE_PATH:-/se-platform}"
WEB_DIST_DIR_PREFIX="${WEB_DIST_DIR_PREFIX:-.next-persistent}"
STARTUP_TIMEOUT_SECONDS="${STARTUP_TIMEOUT_SECONDS:-90}"

mkdir -p "$STATE_DIR"

is_pid_running() {
  local pid="$1"
  kill -0 "$pid" >/dev/null 2>&1
}

get_pgid() {
  local pid="$1"
  ps -o pgid= -p "$pid" 2>/dev/null | tr -d ' '
}

read_pid() {
  local pid_file="$1"
  if [[ -f "$pid_file" ]]; then
    tr -d '[:space:]' < "$pid_file"
  fi
}

cleanup_stale_pid_file() {
  local pid_file="$1"
  local pid
  pid="$(read_pid "$pid_file")"
  if [[ -n "${pid:-}" ]] && ! is_pid_running "$pid"; then
    rm -f "$pid_file"
  fi
}

service_health_url() {
  local name="$1"
  case "$name" in
    agent-runtime)
      echo "http://127.0.0.1:${RUNTIME_PORT}/health"
      ;;
    web)
      echo "http://127.0.0.1:${WEB_PORT}${WEB_BASE_PATH}/api/v1/health"
      ;;
    *)
      return 1
      ;;
  esac
}

print_status() {
  local name="$1"
  local pid_file="$2"
  cleanup_stale_pid_file "$pid_file"
  local pid
  pid="$(read_pid "$pid_file")"
  if [[ -n "${pid:-}" ]]; then
    echo "$name: running (pid $pid)"
    return 0
  fi

  local url
  url="$(service_health_url "$name")"
  if curl -sf "$url" >/dev/null 2>&1; then
    echo "$name: running (healthy external process, no pid file)"
  else
    echo "$name: stopped"
  fi
}

list_port_pids() {
  local port="$1"

  if command -v ss >/dev/null 2>&1; then
    ss -ltnp "sport = :${port}" 2>/dev/null \
      | awk -F'pid=' 'NR > 1 && NF > 1 {split($2,a,",|") ; print a[1]}' \
      | tr -d ' ' \
      | sort -u
    return 0
  fi

  if command -v lsof >/dev/null 2>&1; then
    lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null | sort -u
    return 0
  fi

  if command -v fuser >/dev/null 2>&1; then
    fuser -n tcp "$port" 2>/dev/null \
      | tr ' ' '\n' \
      | sed '/^$/d' \
      | sort -u
    return 0
  fi

  return 0
}

run_source_guards() {
  echo "Running source guards"
  (
    cd "$ROOT_DIR"
    ./scripts/verify-no-legacy-requirement-analysis.sh
  )
}

kill_port_listeners() {
  local port="$1"
  mapfile -t pids < <(list_port_pids "$port")

  if [[ "${#pids[@]}" -eq 0 ]]; then
    return 0
  fi

  echo "Clearing listeners on port ${port}: ${pids[*]}"
  for pid in "${pids[@]}"; do
    if [[ -n "$pid" ]] && is_pid_running "$pid"; then
      kill "$pid" >/dev/null 2>&1 || true
    fi
  done

  sleep 0.5

  for pid in "${pids[@]}"; do
    if [[ -n "$pid" ]] && is_pid_running "$pid"; then
      kill -9 "$pid" >/dev/null 2>&1 || true
    fi
  done
}

wait_for_health() {
  local name="$1"
  local url="$2"
  local timeout_seconds="$3"

  local started_at
  started_at="$(date +%s)"
  while true; do
    if curl -sf "$url" >/dev/null 2>&1; then
      echo "$name healthy at $url"
      return 0
    fi

    local now
    now="$(date +%s)"
    if (( now - started_at >= timeout_seconds )); then
      echo "$name failed to become healthy within ${timeout_seconds}s" >&2
      return 1
    fi

    sleep 0.5
  done
}

stop_pid_file() {
  local name="$1"
  local pid_file="$2"
  local pid
  pid="$(read_pid "$pid_file")"

  if [[ -z "${pid:-}" ]]; then
    echo "$name is not running"
    return 0
  fi

  if is_pid_running "$pid"; then
    local pgid
    pgid="$(get_pgid "$pid")"
    if [[ -n "${pgid:-}" ]]; then
      kill -TERM -- "-${pgid}" >/dev/null 2>&1 || true
    else
      kill "$pid" >/dev/null 2>&1 || true
    fi
    sleep 0.5
    if is_pid_running "$pid"; then
      if [[ -n "${pgid:-}" ]]; then
        kill -KILL -- "-${pgid}" >/dev/null 2>&1 || true
      else
        kill -9 "$pid" >/dev/null 2>&1 || true
      fi
    fi
  fi

  rm -f "$pid_file"
  echo "Stopped $name"
}

start_runtime() {
  cleanup_stale_pid_file "$RUNTIME_PID_FILE"
  local pid
  pid="$(read_pid "$RUNTIME_PID_FILE")"
  if [[ -n "${pid:-}" ]]; then
    echo "agent-runtime already running with pid $pid"
    return 0
  fi

  run_source_guards
  kill_port_listeners "$RUNTIME_PORT"
  : > "$RUNTIME_LOG_FILE"
  nohup setsid bash -lc "cd '$ROOT_DIR/apps/agent-runtime' && exec env PORT='$RUNTIME_PORT' ./node_modules/.bin/tsx src/server.ts </dev/null" >> "$RUNTIME_LOG_FILE" 2>&1 &
  echo $! > "$RUNTIME_PID_FILE"
  echo "Started agent-runtime (pid $(read_pid "$RUNTIME_PID_FILE"))"
  wait_for_health "agent-runtime" "http://127.0.0.1:${RUNTIME_PORT}/health" "$STARTUP_TIMEOUT_SECONDS"
}

build_web() {
  local web_dist_dir
  web_dist_dir="${WEB_DIST_DIR_PREFIX}-$(date +%s)"
  echo "$web_dist_dir" > "$WEB_DIST_FILE"
  echo "Building web for base path ${WEB_BASE_PATH} on port ${WEB_PORT} using dist dir ${web_dist_dir}"
  (
    cd "$ROOT_DIR/apps/web"
    env NEXT_BASE_PATH="$WEB_BASE_PATH" NEXT_PUBLIC_BASE_PATH="$WEB_BASE_PATH" NEXT_DIST_DIR="$web_dist_dir" ./node_modules/.bin/next build
  )
}

start_web() {
  cleanup_stale_pid_file "$WEB_PID_FILE"
  local pid
  pid="$(read_pid "$WEB_PID_FILE")"
  if [[ -n "${pid:-}" ]]; then
    echo "web already running with pid $pid"
    return 0
  fi

  run_source_guards
  kill_port_listeners "$WEB_PORT"
  build_web
  : > "$WEB_LOG_FILE"
  local web_dist_dir
  web_dist_dir="$(cat "$WEB_DIST_FILE")"
  nohup setsid bash -lc "cd '$ROOT_DIR/apps/web' && exec env NEXT_BASE_PATH='$WEB_BASE_PATH' NEXT_PUBLIC_BASE_PATH='$WEB_BASE_PATH' NEXT_DIST_DIR='$web_dist_dir' PORT='$WEB_PORT' HOSTNAME='0.0.0.0' ./node_modules/.bin/next start </dev/null" >> "$WEB_LOG_FILE" 2>&1 &
  echo $! > "$WEB_PID_FILE"
  echo "Started web (pid $(read_pid "$WEB_PID_FILE"))"
  wait_for_health "web" "http://127.0.0.1:${WEB_PORT}${WEB_BASE_PATH}/api/v1/health" "$STARTUP_TIMEOUT_SECONDS"
}

ensure_all() {
  local restart_needed=0

  if ! curl -sf "http://127.0.0.1:${RUNTIME_PORT}/health" >/dev/null 2>&1; then
    echo "Runtime unhealthy or down, restarting"
    stop_pid_file "agent-runtime" "$RUNTIME_PID_FILE" || true
    start_runtime
    restart_needed=1
  fi

  if ! curl -sf "http://127.0.0.1:${WEB_PORT}${WEB_BASE_PATH}/api/v1/health" >/dev/null 2>&1; then
    echo "Web unhealthy or down, restarting"
    stop_pid_file "web" "$WEB_PID_FILE" || true
    start_web
    restart_needed=1
  fi

  if [[ "$restart_needed" -eq 0 ]]; then
    echo "Persistent stack already healthy"
  fi
}

start_all() {
  start_runtime
  start_web
}

stop_all() {
  stop_pid_file "web" "$WEB_PID_FILE"
  stop_pid_file "agent-runtime" "$RUNTIME_PID_FILE"
  kill_port_listeners "$WEB_PORT"
  kill_port_listeners "$RUNTIME_PORT"
}

restart_all() {
  stop_all
  start_all
}

logs_all() {
  touch "$RUNTIME_LOG_FILE" "$WEB_LOG_FILE"
  tail -n 100 -F "$RUNTIME_LOG_FILE" "$WEB_LOG_FILE"
}

COMMAND="${1:-start}"

case "$COMMAND" in
  start)
    start_all
    ;;
  stop)
    stop_all
    ;;
  restart)
    restart_all
    ;;
  status)
    print_status "agent-runtime" "$RUNTIME_PID_FILE"
    print_status "web" "$WEB_PID_FILE"
    ;;
  logs)
    logs_all
    ;;
  ensure)
    ensure_all
    ;;
  start-runtime)
    start_runtime
    ;;
  start-web)
    start_web
    ;;
  *)
    echo "Usage: $0 {start|stop|restart|status|logs|ensure|start-runtime|start-web}" >&2
    exit 1
    ;;
esac
