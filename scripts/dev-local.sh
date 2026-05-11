#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="${ROOT_DIR}/.dev-local"
RUNTIME_PID_FILE="${STATE_DIR}/agent-runtime.pid"
WEB_PID_FILE="${STATE_DIR}/web.pid"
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

AGENT_RUNTIME_PORT="${AGENT_RUNTIME_PORT:-3001}"
WEB_PORT="${WEB_PORT:-3000}"
NEXT_DIST_DIR="${NEXT_DIST_DIR:-.next-local}"
STARTUP_TIMEOUT_SECONDS="${STARTUP_TIMEOUT_SECONDS:-30}"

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

ensure_not_running() {
  local name="$1"
  local pid_file="$2"
  cleanup_stale_pid_file "$pid_file"
  local pid
  pid="$(read_pid "$pid_file")"
  if [[ -n "${pid:-}" ]]; then
    echo "$name already running with pid $pid"
    return 1
  fi
  return 0
}

start_service() {
  local name="$1"
  local pid_file="$2"
  local log_file="$3"
  shift 3

  ensure_not_running "$name" "$pid_file" || return 0

  : > "$log_file"
  nohup setsid "$@" >> "$log_file" 2>&1 &
  echo $! > "$pid_file"

  local pid
  pid="$(read_pid "$pid_file")"
  echo "Started $name (pid $pid)"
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

  return 0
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

  sleep 0.3

  for pid in "${pids[@]}"; do
    if [[ -n "$pid" ]] && is_pid_running "$pid"; then
      kill -9 "$pid" >/dev/null 2>&1 || true
    fi
  done
}

kill_matching_repo_processes() {
  local root_runtime="$ROOT_DIR/apps/agent-runtime"
  local root_web="$ROOT_DIR/apps/web"
  local pgids=()

  while read -r pid pgid _; do
    [[ -n "${pid:-}" && -n "${pgid:-}" ]] || continue
    local cwd=""
    if [[ -L "/proc/${pid}/cwd" ]]; then
      cwd="$(readlink -f "/proc/${pid}/cwd" 2>/dev/null || true)"
    fi

    if [[ "$cwd" == "$root_runtime" || "$cwd" == "$root_web" ]]; then
      pgids+=("$pgid")
    fi
  done < <(ps -eo pid=,pgid=,command=)

  if [[ "${#pgids[@]}" -gt 0 ]]; then
    mapfile -t pgids < <(printf '%s\n' "${pgids[@]}" | tr -d ' ' | sort -u)
  fi

  if [[ "${#pgids[@]}" -eq 0 ]]; then
    return 0
  fi

  echo "Clearing repo dev process groups: ${pgids[*]}"
  for pgid in "${pgids[@]}"; do
    [[ -n "$pgid" ]] || continue
    kill -TERM -- "-${pgid}" >/dev/null 2>&1 || true
  done

  sleep 0.3

  for pgid in "${pgids[@]}"; do
    [[ -n "$pgid" ]] || continue
    kill -KILL -- "-${pgid}" >/dev/null 2>&1 || true
  done
}

stop_service() {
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

    for _ in $(seq 1 50); do
      if ! is_pid_running "$pid"; then
        break
      fi
      sleep 0.1
    done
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

print_status() {
  local name="$1"
  local pid_file="$2"
  cleanup_stale_pid_file "$pid_file"
  local pid
  pid="$(read_pid "$pid_file")"
  if [[ -n "${pid:-}" ]]; then
    echo "$name: running (pid $pid)"
  else
    echo "$name: stopped"
  fi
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

    sleep 0.2
  done
}

start_all() {
  kill_matching_repo_processes
  kill_port_listeners "$AGENT_RUNTIME_PORT"
  kill_port_listeners "$WEB_PORT"

  start_service \
    "agent-runtime" \
    "$RUNTIME_PID_FILE" \
    "$RUNTIME_LOG_FILE" \
    bash -lc "cd '$ROOT_DIR/apps/agent-runtime' && PORT='$AGENT_RUNTIME_PORT' ./node_modules/.bin/tsx watch src/server.ts"

  start_service \
    "web" \
    "$WEB_PID_FILE" \
    "$WEB_LOG_FILE" \
    bash -lc "cd '$ROOT_DIR/apps/web' && PORT='$WEB_PORT' NEXT_DIST_DIR='$NEXT_DIST_DIR' ./node_modules/.bin/next dev"

  wait_for_health "agent-runtime" "http://127.0.0.1:${AGENT_RUNTIME_PORT}/health" "$STARTUP_TIMEOUT_SECONDS"
  wait_for_health "web" "http://127.0.0.1:${WEB_PORT}/api/v1/health" "$STARTUP_TIMEOUT_SECONDS"
}

stop_all() {
  stop_service "web" "$WEB_PID_FILE"
  stop_service "agent-runtime" "$RUNTIME_PID_FILE"
  kill_matching_repo_processes
  kill_port_listeners "$WEB_PORT"
  kill_port_listeners "$AGENT_RUNTIME_PORT"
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
  *)
    echo "Usage: $0 {start|stop|restart|status|logs}" >&2
    exit 1
    ;;
esac
