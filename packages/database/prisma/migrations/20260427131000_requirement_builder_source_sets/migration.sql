-- Requirement Builder source sets and persisted drafts
CREATE TABLE "requirement_builder_source_sets" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "draftGoal" TEXT,
  "focusArea" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "requirement_builder_source_sets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "requirement_builder_source_documents" (
  "sourceSetId" UUID NOT NULL,
  "documentId" UUID NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "requirement_builder_source_documents_pkey" PRIMARY KEY ("sourceSetId", "documentId")
);

CREATE TABLE "requirement_builder_drafts" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "sourceSetId" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "rationale" TEXT NOT NULL,
  "ordinal" INTEGER NOT NULL,
  "acceptedRequirementId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "requirement_builder_drafts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "requirement_builder_source_sets_projectId_updatedAt_idx"
  ON "requirement_builder_source_sets"("projectId", "updatedAt");

CREATE INDEX "requirement_builder_source_documents_documentId_idx"
  ON "requirement_builder_source_documents"("documentId");

CREATE INDEX "requirement_builder_drafts_projectId_sourceSetId_ordinal_idx"
  ON "requirement_builder_drafts"("projectId", "sourceSetId", "ordinal");

CREATE INDEX "requirement_builder_drafts_acceptedRequirementId_idx"
  ON "requirement_builder_drafts"("acceptedRequirementId");

ALTER TABLE "requirement_builder_source_sets"
  ADD CONSTRAINT "requirement_builder_source_sets_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "requirement_builder_source_documents"
  ADD CONSTRAINT "requirement_builder_source_documents_sourceSetId_fkey"
  FOREIGN KEY ("sourceSetId") REFERENCES "requirement_builder_source_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "requirement_builder_source_documents"
  ADD CONSTRAINT "requirement_builder_source_documents_documentId_fkey"
  FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "requirement_builder_drafts"
  ADD CONSTRAINT "requirement_builder_drafts_projectId_fkey"
  FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "requirement_builder_drafts"
  ADD CONSTRAINT "requirement_builder_drafts_sourceSetId_fkey"
  FOREIGN KEY ("sourceSetId") REFERENCES "requirement_builder_source_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "requirement_builder_drafts"
  ADD CONSTRAINT "requirement_builder_drafts_acceptedRequirementId_fkey"
  FOREIGN KEY ("acceptedRequirementId") REFERENCES "requirements"("id") ON DELETE SET NULL ON UPDATE CASCADE;
