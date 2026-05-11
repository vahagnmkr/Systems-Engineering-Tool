-- AlterTable
ALTER TABLE "requirements"
ADD COLUMN "analysisCount" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "requirement_analyses" (
    "id" UUID NOT NULL,
    "requirementId" UUID NOT NULL,
    "projectId" UUID NOT NULL,
    "score" INTEGER NOT NULL,
    "scoreBreakdown" JSONB NOT NULL,
    "explanation" TEXT NOT NULL,
    "suggestedRewrite" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "analysisNumber" INTEGER NOT NULL,
    "analyzedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "requirement_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "requirement_analyses_requirementId_analysisNumber_idx"
ON "requirement_analyses"("requirementId", "analysisNumber");

-- AddForeignKey
ALTER TABLE "requirement_analyses"
ADD CONSTRAINT "requirement_analyses_requirementId_fkey"
FOREIGN KEY ("requirementId") REFERENCES "requirements"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "requirement_analyses"
ADD CONSTRAINT "requirement_analyses_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;
