-- CreateEnum
CREATE TYPE "SempDocumentStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "SempSectionStatus" AS ENUM ('NOT_STARTED', 'IN_PROGRESS', 'READY_FOR_REVIEW', 'REVIEWED', 'APPROVED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "SempArtifactType" AS ENUM ('MATRIX', 'REGISTER', 'TABLE', 'APPENDIX', 'NOTE');

-- CreateEnum
CREATE TYPE "SempFindingSeverity" AS ENUM ('INFO', 'WARNING', 'ERROR');

-- CreateEnum
CREATE TYPE "SempFindingStatus" AS ENUM ('OPEN', 'RESOLVED', 'ACCEPTED');

-- CreateEnum
CREATE TYPE "SempAnalysisRunType" AS ENUM ('READINESS', 'SECTION_DRAFT', 'EVIDENCE_MAP', 'ARTIFACT_GENERATION', 'REVIEW');

-- CreateEnum
CREATE TYPE "SempAnalysisRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "SempExportFormat" AS ENUM ('DOCX', 'PDF', 'JSON');

-- CreateEnum
CREATE TYPE "SempExportStatus" AS ENUM ('QUEUED', 'GENERATED', 'FAILED');

-- CreateTable
CREATE TABLE "semp_documents" (
    "id" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "versionLabel" TEXT,
    "summary" TEXT,
    "templateVersion" TEXT NOT NULL DEFAULT 'v1',
    "status" "SempDocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "readinessScore" DOUBLE PRECISION,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "semp_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "semp_sections" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "sectionKey" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "kind" TEXT NOT NULL,
    "generationPolicy" TEXT NOT NULL,
    "status" "SempSectionStatus" NOT NULL DEFAULT 'NOT_STARTED',
    "contentMarkdown" TEXT,
    "generatedMarkdown" TEXT,
    "guidanceMarkdown" TEXT,
    "readinessScore" DOUBLE PRECISION,
    "confidenceScore" DOUBLE PRECISION,
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "requiredInputsJson" JSONB,
    "evidenceJson" JSONB,
    "warningsJson" JSONB,
    "metadataJson" JSONB,
    "lastAnalyzedAt" TIMESTAMP(3),
    "lastEditedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "semp_sections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "semp_input_profiles" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'NOT_STARTED',
    "completionPercent" INTEGER NOT NULL DEFAULT 0,
    "dataJson" JSONB,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "semp_input_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "semp_artifacts" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "sectionId" UUID,
    "type" "SempArtifactType" NOT NULL,
    "name" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "contentJson" JSONB,
    "contentMarkdown" TEXT,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "semp_artifacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "semp_review_findings" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "sectionId" UUID,
    "analysisRunId" UUID,
    "severity" "SempFindingSeverity" NOT NULL,
    "status" "SempFindingStatus" NOT NULL DEFAULT 'OPEN',
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "recommendation" TEXT,
    "evidenceJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "semp_review_findings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "semp_analysis_runs" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "sectionId" UUID,
    "runType" "SempAnalysisRunType" NOT NULL,
    "status" "SempAnalysisRunStatus" NOT NULL DEFAULT 'QUEUED',
    "sectionKey" TEXT,
    "summary" TEXT,
    "provider" TEXT,
    "model" TEXT,
    "inputJson" JSONB,
    "resultJson" JSONB,
    "errorMessage" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "semp_analysis_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "semp_exports" (
    "id" UUID NOT NULL,
    "documentId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "format" "SempExportFormat" NOT NULL,
    "status" "SempExportStatus" NOT NULL DEFAULT 'QUEUED',
    "templateVersion" TEXT,
    "filename" TEXT,
    "storageKey" TEXT,
    "metadataJson" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "semp_exports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "semp_documents_projectId_updatedAt_idx" ON "semp_documents"("projectId", "updatedAt");

-- CreateIndex
CREATE INDEX "semp_sections_projectId_status_idx" ON "semp_sections"("projectId", "status");

-- CreateIndex
CREATE INDEX "semp_sections_projectId_ordinal_idx" ON "semp_sections"("projectId", "ordinal");

-- CreateIndex
CREATE UNIQUE INDEX "semp_sections_documentId_sectionKey_key" ON "semp_sections"("documentId", "sectionKey");

-- CreateIndex
CREATE INDEX "semp_input_profiles_projectId_slug_idx" ON "semp_input_profiles"("projectId", "slug");

-- CreateIndex
CREATE UNIQUE INDEX "semp_input_profiles_documentId_slug_key" ON "semp_input_profiles"("documentId", "slug");

-- CreateIndex
CREATE INDEX "semp_artifacts_projectId_type_idx" ON "semp_artifacts"("projectId", "type");

-- CreateIndex
CREATE INDEX "semp_artifacts_sectionId_createdAt_idx" ON "semp_artifacts"("sectionId", "createdAt");

-- CreateIndex
CREATE INDEX "semp_review_findings_projectId_severity_idx" ON "semp_review_findings"("projectId", "severity");

-- CreateIndex
CREATE INDEX "semp_review_findings_analysisRunId_createdAt_idx" ON "semp_review_findings"("analysisRunId", "createdAt");

-- CreateIndex
CREATE INDEX "semp_analysis_runs_projectId_runType_createdAt_idx" ON "semp_analysis_runs"("projectId", "runType", "createdAt");

-- CreateIndex
CREATE INDEX "semp_analysis_runs_documentId_createdAt_idx" ON "semp_analysis_runs"("documentId", "createdAt");

-- CreateIndex
CREATE INDEX "semp_exports_projectId_format_createdAt_idx" ON "semp_exports"("projectId", "format", "createdAt");

-- AddForeignKey
ALTER TABLE "semp_documents" ADD CONSTRAINT "semp_documents_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_sections" ADD CONSTRAINT "semp_sections_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "semp_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_sections" ADD CONSTRAINT "semp_sections_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_input_profiles" ADD CONSTRAINT "semp_input_profiles_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "semp_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_input_profiles" ADD CONSTRAINT "semp_input_profiles_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_artifacts" ADD CONSTRAINT "semp_artifacts_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "semp_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_artifacts" ADD CONSTRAINT "semp_artifacts_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_artifacts" ADD CONSTRAINT "semp_artifacts_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "semp_sections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_review_findings" ADD CONSTRAINT "semp_review_findings_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "semp_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_review_findings" ADD CONSTRAINT "semp_review_findings_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_review_findings" ADD CONSTRAINT "semp_review_findings_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "semp_sections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_review_findings" ADD CONSTRAINT "semp_review_findings_analysisRunId_fkey" FOREIGN KEY ("analysisRunId") REFERENCES "semp_analysis_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_analysis_runs" ADD CONSTRAINT "semp_analysis_runs_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "semp_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_analysis_runs" ADD CONSTRAINT "semp_analysis_runs_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_analysis_runs" ADD CONSTRAINT "semp_analysis_runs_sectionId_fkey" FOREIGN KEY ("sectionId") REFERENCES "semp_sections"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_exports" ADD CONSTRAINT "semp_exports_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "semp_documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "semp_exports" ADD CONSTRAINT "semp_exports_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "architecture_requirement_candidates_architectureAnalysisId_crea" RENAME TO "architecture_requirement_candidates_architectureAnalysisId__idx";
