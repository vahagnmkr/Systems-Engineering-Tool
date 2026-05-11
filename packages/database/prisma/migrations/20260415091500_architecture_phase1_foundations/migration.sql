-- Extend analysis job enum for architecture workflows
ALTER TYPE "AnalysisJobType" ADD VALUE 'ARCHITECTURE_ANALYSIS';
ALTER TYPE "AnalysisJobType" ADD VALUE 'ARCHITECTURE_GENERATION';

-- Create tables
CREATE TABLE "architecture_versions" (
  "id" UUID NOT NULL,
  "architectureId" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "versionNumber" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  "diagramMermaid" TEXT,
  "decisionOverview" TEXT,
  "changeSummary" TEXT,
  "sourceJson" JSONB,
  "createdByUserId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "architecture_versions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "architecture_elements" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "architectureVersionId" UUID NOT NULL,
  "key" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "description" TEXT,
  "metadataJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "architecture_elements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "architecture_relationships" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "architectureVersionId" UUID NOT NULL,
  "sourceElementId" UUID NOT NULL,
  "targetElementId" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "description" TEXT,
  "metadataJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "architecture_relationships_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "architecture_analyses" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "architectureId" UUID NOT NULL,
  "architectureVersionId" UUID,
  "jobId" UUID,
  "analysisType" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "summary" TEXT,
  "findingsJson" JSONB,
  "recommendationsJson" JSONB,
  "provider" TEXT,
  "model" TEXT,
  "createdByUserId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "architecture_analyses_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "architecture_requirement_candidates" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "architectureAnalysisId" UUID,
  "architectureVersionId" UUID,
  "requirementId" UUID,
  "candidateKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "rationale" TEXT,
  "confidence" DOUBLE PRECISION,
  "metadataJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "architecture_requirement_candidates_pkey" PRIMARY KEY ("id")
);

-- Alter tables
ALTER TABLE "architecture" ADD COLUMN "currentVersionId" UUID;
ALTER TABLE "analysis_jobs" ADD COLUMN "architectureId" UUID;
ALTER TABLE "analysis_jobs" ADD COLUMN "architectureVersionId" UUID;

-- Backfill one version and one root element for each existing architecture record.
-- Reuse architecture.id as both the seeded version id and the seeded root element id so
-- existing requirement_architecture_links rows stay valid when retargeted to architecture_elements.
INSERT INTO "architecture_versions" (
  "id",
  "architectureId",
  "projectId",
  "versionNumber",
  "status",
  "diagramMermaid",
  "decisionOverview",
  "sourceJson",
  "createdAt",
  "updatedAt"
)
SELECT
  a."id",
  a."id",
  a."projectId",
  a."version",
  a."status",
  a."diagramMermaid",
  a."decisionOverview",
  jsonb_build_object('legacyArchitectureId', a."id", 'seededFromArchitectureTable', true),
  a."createdAt",
  a."updatedAt"
FROM "architecture" a
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "architecture_elements" (
  "id",
  "projectId",
  "architectureVersionId",
  "key",
  "name",
  "kind",
  "description",
  "metadataJson",
  "createdAt",
  "updatedAt"
)
SELECT
  a."id",
  a."projectId",
  a."id",
  'legacy-root',
  COALESCE(NULLIF(a."status", ''), 'Architecture') || ' Root',
  'SYSTEM',
  a."decisionOverview",
  jsonb_build_object('legacyArchitectureId', a."id", 'seededRootElement', true),
  a."createdAt",
  a."updatedAt"
FROM "architecture" a
ON CONFLICT ("id") DO NOTHING;

UPDATE "architecture"
SET "currentVersionId" = "id"
WHERE "currentVersionId" IS NULL;

-- Indexes
CREATE UNIQUE INDEX "architecture_currentVersionId_key" ON "architecture"("currentVersionId");
CREATE UNIQUE INDEX "architecture_versions_architectureId_versionNumber_key" ON "architecture_versions"("architectureId", "versionNumber");
CREATE INDEX "architecture_versions_projectId_createdAt_idx" ON "architecture_versions"("projectId", "createdAt");
CREATE UNIQUE INDEX "architecture_elements_architectureVersionId_key_key" ON "architecture_elements"("architectureVersionId", "key");
CREATE INDEX "architecture_elements_projectId_kind_idx" ON "architecture_elements"("projectId", "kind");
CREATE INDEX "architecture_relationships_architectureVersionId_kind_idx" ON "architecture_relationships"("architectureVersionId", "kind");
CREATE INDEX "architecture_relationships_projectId_sourceElementId_idx" ON "architecture_relationships"("projectId", "sourceElementId");
CREATE INDEX "architecture_relationships_projectId_targetElementId_idx" ON "architecture_relationships"("projectId", "targetElementId");
CREATE UNIQUE INDEX "architecture_analyses_jobId_key" ON "architecture_analyses"("jobId");
CREATE INDEX "architecture_analyses_projectId_createdAt_idx" ON "architecture_analyses"("projectId", "createdAt");
CREATE INDEX "architecture_analyses_architectureId_createdAt_idx" ON "architecture_analyses"("architectureId", "createdAt");
CREATE UNIQUE INDEX "architecture_requirement_candidates_projectId_candidateKey_key" ON "architecture_requirement_candidates"("projectId", "candidateKey");
CREATE INDEX "architecture_requirement_candidates_architectureAnalysisId_createdAt_idx" ON "architecture_requirement_candidates"("architectureAnalysisId", "createdAt");
CREATE INDEX "architecture_requirement_candidates_requirementId_createdAt_idx" ON "architecture_requirement_candidates"("requirementId", "createdAt");
CREATE INDEX "analysis_jobs_architectureId_createdAt_idx" ON "analysis_jobs"("architectureId", "createdAt");
CREATE INDEX "analysis_jobs_architectureVersionId_createdAt_idx" ON "analysis_jobs"("architectureVersionId", "createdAt");

-- Foreign keys
ALTER TABLE "architecture" ADD CONSTRAINT "architecture_currentVersionId_fkey" FOREIGN KEY ("currentVersionId") REFERENCES "architecture_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "architecture_versions" ADD CONSTRAINT "architecture_versions_architectureId_fkey" FOREIGN KEY ("architectureId") REFERENCES "architecture"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "architecture_versions" ADD CONSTRAINT "architecture_versions_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "architecture_versions" ADD CONSTRAINT "architecture_versions_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "architecture_elements" ADD CONSTRAINT "architecture_elements_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "architecture_elements" ADD CONSTRAINT "architecture_elements_architectureVersionId_fkey" FOREIGN KEY ("architectureVersionId") REFERENCES "architecture_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "architecture_relationships" ADD CONSTRAINT "architecture_relationships_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "architecture_relationships" ADD CONSTRAINT "architecture_relationships_architectureVersionId_fkey" FOREIGN KEY ("architectureVersionId") REFERENCES "architecture_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "architecture_relationships" ADD CONSTRAINT "architecture_relationships_sourceElementId_fkey" FOREIGN KEY ("sourceElementId") REFERENCES "architecture_elements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "architecture_relationships" ADD CONSTRAINT "architecture_relationships_targetElementId_fkey" FOREIGN KEY ("targetElementId") REFERENCES "architecture_elements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "analysis_jobs" ADD CONSTRAINT "analysis_jobs_architectureId_fkey" FOREIGN KEY ("architectureId") REFERENCES "architecture"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "analysis_jobs" ADD CONSTRAINT "analysis_jobs_architectureVersionId_fkey" FOREIGN KEY ("architectureVersionId") REFERENCES "architecture_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "architecture_analyses" ADD CONSTRAINT "architecture_analyses_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "architecture_analyses" ADD CONSTRAINT "architecture_analyses_architectureId_fkey" FOREIGN KEY ("architectureId") REFERENCES "architecture"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "architecture_analyses" ADD CONSTRAINT "architecture_analyses_architectureVersionId_fkey" FOREIGN KEY ("architectureVersionId") REFERENCES "architecture_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "architecture_analyses" ADD CONSTRAINT "architecture_analyses_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "analysis_jobs"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "architecture_analyses" ADD CONSTRAINT "architecture_analyses_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "architecture_requirement_candidates" ADD CONSTRAINT "architecture_requirement_candidates_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "architecture_requirement_candidates" ADD CONSTRAINT "architecture_requirement_candidates_architectureAnalysisId_fkey" FOREIGN KEY ("architectureAnalysisId") REFERENCES "architecture_analyses"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "architecture_requirement_candidates" ADD CONSTRAINT "architecture_requirement_candidates_architectureVersionId_fkey" FOREIGN KEY ("architectureVersionId") REFERENCES "architecture_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "architecture_requirement_candidates" ADD CONSTRAINT "architecture_requirement_candidates_requirementId_fkey" FOREIGN KEY ("requirementId") REFERENCES "requirements"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "requirement_architecture_links" DROP CONSTRAINT "requirement_architecture_links_architectureElementId_fkey";
ALTER TABLE "requirement_architecture_links" ADD CONSTRAINT "requirement_architecture_links_architectureElementId_fkey" FOREIGN KEY ("architectureElementId") REFERENCES "architecture_elements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
