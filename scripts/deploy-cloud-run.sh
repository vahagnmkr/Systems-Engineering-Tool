#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${PROJECT_ID:?Set PROJECT_ID}"
REGION="${REGION:-us-central1}"
WEB_SERVICE="${WEB_SERVICE:-se-platform-web}"
AGENT_SERVICE="${AGENT_SERVICE:-se-platform-agent-runtime}"
REPOSITORY="${REPOSITORY:-se-platform}"
IMAGE_PREFIX="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPOSITORY}"
STAMP="$(date +%Y%m%d-%H%M%S)"
WEB_IMAGE="${IMAGE_PREFIX}/web:${STAMP}"
AGENT_IMAGE="${IMAGE_PREFIX}/agent-runtime:${STAMP}"

: "${DATABASE_URL:?Set DATABASE_URL}"
: "${REDIS_URL:?Set REDIS_URL}"
: "${S3_ENDPOINT:?Set S3_ENDPOINT}"
: "${S3_BUCKET:?Set S3_BUCKET}"
: "${AGENT_RUNTIME_SECRET:?Set AGENT_RUNTIME_SECRET}"
: "${OPENAI_CODEX_ENCRYPTION_KEY:?Set OPENAI_CODEX_ENCRYPTION_KEY}"

gcloud config set project "$PROJECT_ID"

gcloud artifacts repositories describe "$REPOSITORY" --location "$REGION" >/dev/null 2>&1 || \
  gcloud artifacts repositories create "$REPOSITORY" \
    --repository-format=docker \
    --location="$REGION" \
    --description="SE Platform containers"

TMP_AGENT="$(mktemp)"
TMP_WEB="$(mktemp)"

cat > "$TMP_AGENT" <<YAML
steps:
  - name: gcr.io/cloud-builders/docker
    args: ['build', '-f', 'docker/Dockerfile.agent-runtime', '-t', '${AGENT_IMAGE}', '.']
images:
  - '${AGENT_IMAGE}'
YAML

cat > "$TMP_WEB" <<YAML
steps:
  - name: gcr.io/cloud-builders/docker
    args: ['build', '-f', 'docker/Dockerfile.web', '-t', '${WEB_IMAGE}', '.']
images:
  - '${WEB_IMAGE}'
YAML

gcloud builds submit . --config "$TMP_AGENT"
gcloud builds submit . --config "$TMP_WEB"

gcloud run deploy "$AGENT_SERVICE" \
  --image "$AGENT_IMAGE" \
  --region "$REGION" \
  --platform managed \
  --allow-unauthenticated \
  --port 3001 \
  --set-env-vars "DATABASE_URL=${DATABASE_URL},REDIS_URL=${REDIS_URL},S3_ENDPOINT=${S3_ENDPOINT},S3_BUCKET=${S3_BUCKET},AGENT_RUNTIME_SECRET=${AGENT_RUNTIME_SECRET},OPENAI_CODEX_ENCRYPTION_KEY=${OPENAI_CODEX_ENCRYPTION_KEY}"

AGENT_URL="$(gcloud run services describe "$AGENT_SERVICE" --region "$REGION" --format='value(status.url)')"

gcloud run deploy "$WEB_SERVICE" \
  --image "$WEB_IMAGE" \
  --region "$REGION" \
  --platform managed \
  --allow-unauthenticated \
  --port 3000 \
  --set-env-vars "DATABASE_URL=${DATABASE_URL},AGENT_RUNTIME_URL=${AGENT_URL},AGENT_RUNTIME_SECRET=${AGENT_RUNTIME_SECRET},OPENAI_CODEX_ENCRYPTION_KEY=${OPENAI_CODEX_ENCRYPTION_KEY},NEXTAUTH_URL=${NEXTAUTH_URL:-},NEXTAUTH_SECRET=${NEXTAUTH_SECRET:-}"

echo "Cloud Run deployed. Agent URL: ${AGENT_URL}"
echo "Next: firebase deploy --only hosting --project ${PROJECT_ID}"
