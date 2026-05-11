-- Create enums
CREATE TYPE "WorkspaceRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER', 'VIEWER');
CREATE TYPE "RequirementLifecycleState" AS ENUM (
  'DRAFT',
  'ANALYZED',
  'NEEDS_CLARIFICATION',
  'READY_FOR_REVIEW',
  'REVIEWED',
  'ACCEPTED',
  'BASELINED',
  'CHANGED_AFTER_BASELINE',
  'VERIFICATION_LINKED',
  'VERIFIED'
);
CREATE TYPE "AnalysisJobStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED');
CREATE TYPE "AnalysisJobType" AS ENUM ('REQUIREMENT_ANALYSIS');
CREATE TYPE "ProjectEventType" AS ENUM (
  'PROJECT_CREATED',
  'REQUIREMENT_CREATED',
  'REQUIREMENT_UPDATED',
  'REQUIREMENT_ANALYZED',
  'REQUIREMENT_REWRITE_ACCEPTED',
  'REQUIREMENT_BASELINED',
  'REQUIREMENT_TRACE_LINKED',
  'TEST_CASE_CREATED',
  'RISK_CREATED',
  'ARCHITECTURE_UPDATED'
);

-- Create tables
CREATE TABLE "workspaces" (
  "id" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "slug" TEXT NOT NULL,
  "ownerId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "workspaces_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "workspace_memberships" (
  "workspaceId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "role" "WorkspaceRole" NOT NULL DEFAULT 'MEMBER',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_memberships_pkey" PRIMARY KEY ("workspaceId", "userId")
);

CREATE TABLE "requirement_revisions" (
  "id" UUID NOT NULL,
  "requirementId" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "revisionNumber" INTEGER NOT NULL,
  "text" TEXT NOT NULL,
  "status" "RequirementStatus" NOT NULL,
  "lifecycleState" "RequirementLifecycleState" NOT NULL,
  "score" DOUBLE PRECISION,
  "suggestedRewrite" TEXT,
  "snapshotJson" JSONB,
  "changeReason" TEXT,
  "createdByUserId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "requirement_revisions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "project_events" (
  "id" UUID NOT NULL,
  "workspaceId" UUID,
  "projectId" UUID NOT NULL,
  "requirementId" UUID,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "eventType" "ProjectEventType" NOT NULL,
  "summary" TEXT NOT NULL,
  "detailJson" JSONB,
  "actorUserId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "project_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "analysis_jobs" (
  "id" UUID NOT NULL,
  "workspaceId" UUID,
  "projectId" UUID NOT NULL,
  "requirementId" UUID,
  "jobType" "AnalysisJobType" NOT NULL,
  "status" "AnalysisJobStatus" NOT NULL DEFAULT 'QUEUED',
  "provider" TEXT,
  "model" TEXT,
  "requestedByUserId" UUID,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "errorMessage" TEXT,
  "resultJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "analysis_jobs_pkey" PRIMARY KEY ("id")
);

-- Alter tables
ALTER TABLE "projects" ADD COLUMN "workspaceId" UUID;
ALTER TABLE "requirements" ADD COLUMN "lifecycleState" "RequirementLifecycleState" NOT NULL DEFAULT 'DRAFT';
ALTER TABLE "requirements" ADD COLUMN "baselineLabel" TEXT;
ALTER TABLE "requirements" ADD COLUMN "changeReason" TEXT;
ALTER TABLE "requirement_architecture_links" ADD COLUMN "notes" TEXT;
ALTER TABLE "requirement_architecture_links" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "requirement_test_links" ADD COLUMN "notes" TEXT;
ALTER TABLE "requirement_test_links" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "requirement_risk_links" ADD COLUMN "notes" TEXT;
ALTER TABLE "requirement_risk_links" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Indexes
CREATE UNIQUE INDEX "workspaces_slug_key" ON "workspaces"("slug");
CREATE INDEX "requirement_revisions_requirementId_revisionNumber_idx" ON "requirement_revisions"("requirementId", "revisionNumber");
CREATE INDEX "project_events_projectId_createdAt_idx" ON "project_events"("projectId", "createdAt");
CREATE INDEX "project_events_requirementId_createdAt_idx" ON "project_events"("requirementId", "createdAt");
CREATE INDEX "analysis_jobs_projectId_createdAt_idx" ON "analysis_jobs"("projectId", "createdAt");
CREATE INDEX "analysis_jobs_requirementId_createdAt_idx" ON "analysis_jobs"("requirementId", "createdAt");

-- Foreign keys
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "workspace_memberships" ADD CONSTRAINT "workspace_memberships_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "workspace_memberships" ADD CONSTRAINT "workspace_memberships_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "workspaces"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "requirement_revisions" ADD CONSTRAINT "requirement_revisions_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "requirement_revisions" ADD CONSTRAINT "requirement_revisions_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "requirement_revisions" ADD CONSTRAINT "requirement_revisions_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "project_events" ADD CONSTRAINT "project_events_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_events" ADD CONSTRAINT "project_events_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "project_events" ADD CONSTRAINT "project_events_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "analysis_jobs" ADD CONSTRAINT "analysis_jobs_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "analysis_jobs" ADD CONSTRAINT "analysis_jobs_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "analysis_jobs" ADD CONSTRAINT "analysis_jobs_requestedByUserId_fkey" FOREIGN KEY ("requestedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
