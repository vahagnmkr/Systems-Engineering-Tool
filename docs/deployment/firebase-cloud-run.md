# Firebase Hosting + Cloud Run Deployment

This project is a dynamic Next.js + agent-runtime application. Do **not** deploy it as static HTML. The production shape is:

- Firebase Hosting: public HTTPS entry point and optional custom domain.
- Cloud Run `se-platform-web`: Next.js app/API routes.
- Cloud Run `se-platform-agent-runtime`: agent/runtime API called by the web service.
- Managed Postgres: Cloud SQL for PostgreSQL, Neon, Supabase, or another secure Postgres host.
- Redis: Memorystore/Redis Cloud/Upstash if queue-backed runtime paths are enabled.
- Object storage: Firebase Storage / Google Cloud Storage once document upload storage is wired; current runtime only validates `S3_ENDPOINT` and `S3_BUCKET`.

## What this gives you

- A stable HTTPS URL from Firebase Hosting.
- Access from any device without starting local dev processes.
- Cloud Run service restarts and deploy history.
- Firebase custom domains and Google-managed TLS.
- Clear separation between public web traffic and backend/runtime services.

## Files added for deployment

- `firebase.json` — rewrites all Firebase Hosting traffic to Cloud Run service `se-platform-web` in `us-central1`.
- `.firebaserc.example` — template for your Firebase project id.
- `docker/Dockerfile.web` — production container for the Next.js app.
- `docker/Dockerfile.agent-runtime` — production container for the runtime service.
- `.dockerignore` — keeps local/dev artifacts out of container builds.
- `scripts/deploy-cloud-run.sh` — optional deployment helper using `gcloud` + `firebase` CLI.

## Firebase/GCP console setup

### 1. Create or select a Firebase project

In Firebase Console:

1. Go to <https://console.firebase.google.com/>.
2. Create a project or select an existing project.
3. Note the Firebase/GCP project id, for example `se-platform-prod`.
4. Upgrade the project to the Blaze plan if Cloud Run/Cloud SQL are needed.

### 2. Enable Firebase Hosting

In Firebase Console:

1. Open **Build → Hosting**.
2. Click **Get started**.
3. You do not need to deploy from the console yet; this repo has `firebase.json`.

### 3. Choose the database

Recommended easiest path: **Neon or Supabase Postgres**.

Recommended Google-native path: **Cloud SQL for PostgreSQL**.

You need one production `DATABASE_URL` in this form:

```txt
postgresql://USER:PASSWORD@HOST:PORT/DATABASE?sslmode=require
```

After the database exists, run migrations from a trusted machine or Cloud Shell:

```bash
cd se-platform
corepack pnpm install --frozen-lockfile
DATABASE_URL='postgresql://...' corepack pnpm --filter @se-platform/database exec prisma migrate deploy
```

### 4. Choose Redis

For first production deploy, use one of:

- Upstash Redis — easiest public TLS endpoint.
- Redis Cloud — also simple.
- Google Memorystore — more Google-native, but requires VPC connector setup.

Set:

```txt
REDIS_URL=redis://... or rediss://...
```

Note: the current code primarily validates this env var. If Redis-backed queues become active, use a real managed Redis rather than the old local container.

### 5. Storage

Current code only requires:

```txt
S3_ENDPOINT=...
S3_BUCKET=...
```

For now, you may use placeholder compatible values if storage-backed upload flows are not enabled. For production document storage, the next implementation step should replace the MinIO-style env contract with Google Cloud Storage/Firebase Storage client calls.

### 6. Runtime shared secret

Generate a long shared secret. Use the same value for both Cloud Run services:

```bash
openssl rand -base64 48
```

Set it as:

```txt
AGENT_RUNTIME_SECRET=<generated value>
```

The web app sends this as a bearer token to the agent runtime. The runtime rejects non-health requests without it.

## Local CLI setup on your machine

Install tools:

```bash
npm install -g firebase-tools
```

Install or use Google Cloud SDK:

```bash
gcloud --version
firebase --version
```

Login:

```bash
gcloud auth login
firebase login
```

Set project:

```bash
gcloud config set project YOUR_FIREBASE_PROJECT_ID
cp .firebaserc.example .firebaserc
# edit .firebaserc and replace REPLACE_WITH_FIREBASE_PROJECT_ID
```

## One-command deployment helper

From the repo root, export production env vars first. Do not commit these values.

```bash
export PROJECT_ID='YOUR_FIREBASE_PROJECT_ID'
export REGION='us-central1'
export DATABASE_URL='postgresql://USER:PASSWORD@HOST:PORT/DATABASE?sslmode=require'
export REDIS_URL='rediss://...'
export S3_ENDPOINT='https://storage.googleapis.com'
export S3_BUCKET='YOUR_BUCKET_NAME'
export AGENT_RUNTIME_SECRET='GENERATED_LONG_SECRET'
export OPENAI_CODEX_ENCRYPTION_KEY='32_BYTE_OR_LONGER_SECRET'
export NEXTAUTH_URL='https://YOUR_FIREBASE_SITE.web.app'
export NEXTAUTH_SECRET='GENERATED_LONG_SECRET'

./scripts/deploy-cloud-run.sh
firebase deploy --only hosting --project "$PROJECT_ID"
```

The script:

1. Enables required APIs.
2. Creates an Artifact Registry Docker repo if missing.
3. Builds and pushes web/runtime images with Cloud Build.
4. Deploys both Cloud Run services.
5. Prints the runtime URL used by the web service.
6. Leaves Firebase Hosting deploy as the final explicit command.

## Manual deployment commands

If you prefer manual control, build/deploy the runtime first:

```bash
gcloud builds submit . \
  --tag us-central1-docker.pkg.dev/PROJECT_ID/se-platform/agent-runtime:latest \
  --file docker/Dockerfile.agent-runtime

gcloud run deploy se-platform-agent-runtime \
  --image us-central1-docker.pkg.dev/PROJECT_ID/se-platform/agent-runtime:latest \
  --region us-central1 \
  --allow-unauthenticated \
  --port 3001 \
  --set-env-vars DATABASE_URL='...',REDIS_URL='...',S3_ENDPOINT='...',S3_BUCKET='...',AGENT_RUNTIME_SECRET='...',OPENAI_CODEX_ENCRYPTION_KEY='...'
```

Then deploy web:

```bash
AGENT_URL="$(gcloud run services describe se-platform-agent-runtime --region us-central1 --format='value(status.url)')"

gcloud builds submit . \
  --tag us-central1-docker.pkg.dev/PROJECT_ID/se-platform/web:latest \
  --file docker/Dockerfile.web

gcloud run deploy se-platform-web \
  --image us-central1-docker.pkg.dev/PROJECT_ID/se-platform/web:latest \
  --region us-central1 \
  --allow-unauthenticated \
  --port 3000 \
  --set-env-vars DATABASE_URL='...',AGENT_RUNTIME_URL="$AGENT_URL",AGENT_RUNTIME_SECRET='...',OPENAI_CODEX_ENCRYPTION_KEY='...',NEXTAUTH_URL='https://YOUR_SITE.web.app',NEXTAUTH_SECRET='...'

firebase deploy --only hosting --project PROJECT_ID
```

## Post-deploy checks

Replace `YOUR_SITE` with your Firebase Hosting site:

```bash
curl -i https://YOUR_SITE.web.app/api/v1/health
curl -i https://YOUR_SITE.web.app/projects
```

Expected:

- `/api/v1/health` returns JSON with `data.status: ok`.
- `/projects` returns HTTP 200.
- Health payload runtime should show available/ok after `AGENT_RUNTIME_URL` is set correctly.

## Security notes

- Do not commit `.firebaserc` if you do not want the project id in the repo.
- Do not commit `.env`, `.env.local`, database URLs, OAuth secrets, or runtime secrets.
- The agent runtime allows unauthenticated Cloud Run ingress so the web app can call it without Google service-to-service token code. Runtime actions are protected with `AGENT_RUNTIME_SECRET`.
- A stronger future hardening step is to make agent-runtime private and add Google-signed ID token service-to-service calls from the web service.

## Known follow-up work

Before production users beyond you:

1. Replace placeholder storage config with a real GCS/Firebase Storage implementation.
2. Decide whether Redis is truly required; remove it if unused or provision managed Redis if queue paths are active.
3. Add real app auth/authorization before sharing with external users.
4. Add a CI deploy workflow after the first manual deployment succeeds.
