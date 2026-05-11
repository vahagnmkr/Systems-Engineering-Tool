#!/usr/bin/env bash
set -euo pipefail

PROJECT_ID="${PROJECT_ID:?Set PROJECT_ID to your Google/Firebase project id}"
REGION="${REGION:-us-central1}"
WEB_SERVICE="${WEB_SERVICE:-se-platform-web}"
AGENT_SERVICE="${AGENT_SERVICE:-se-platform-agent-runtime}"
REPOSITORY="${REPOSITORY:-se-platform}"
IMAGE_PREFIX="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPOSITORY}"

: "${DATABASE_URL:?Set DATABASE_URL for managed Postgres}"
: "${REDIS_URL:?Set REDIS_URL for managed Redis or compatible Redis endpoint}"
: "${S3_ENDPOINT:?Set S3_ENDPOINT for GCS/S3-compatible storage endpoint}"
: "${S3_BUCKET:?Set S3_BUCKET}"
: "${AGENT_RUNTIME_SECRET:?Set AGENT_RUNTIME_SECRET; use the same value for web and agent runtime}"
: "${OPENAI_CODEX_ENCRYPTION_KEY:?Set OPENAI_CODEX_ENCRYPTION_KEY}"

WEB_IMAGE="${IMAGE_PREFIX}/web:$(date +%Y%m%d-%H%M%S)"
AGENT_IMAGE="${IMAGE_PREFIX}/agent-runtime:$(date +%Y%m%d-%H%M%S)"

printf 'Using project %s in %s\n' "$PROJECT_ID" "$REGION"

gcloud config set project "$PROJECT_ID"
gcloud services enable \
  artifactregistry.googleapis.com \
  cloudbuild.googleapis.com \
  run.googleapis.com \
  firebase.googleapis.com \
  firebasehosting.googleapis.com

gcloud artifacts repositories describe "$REPOSITORY" --location "$REGION" >/dev/null 2>&1 || \
  gcloud artifacts repositories create "$REPOSITORY" \
    --repository-format=docker \
    --location="$REGION" \
    --description="SE Platform containers"

gcloud builds submit . --tag "$AGENT_IMAGE" --file docker/Dockerfile.agent-runtime
gcloud builds submit . --tag "$WEB_IMAGE" --file docker/Dockerfile.web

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

printf '\nCloud Run deployed. Agent URL: %s\n' "$AGENT_URL"
printf 'Now run: firebase deploy --only hosting --project %s\n' "$PROJECT_ID"
