-- Create requirement categories
CREATE TABLE "requirement_categories" (
  "id" UUID NOT NULL,
  "projectId" UUID NOT NULL,
  "name" TEXT NOT NULL,
  "number" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "requirement_categories_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "requirement_categories_projectId_number_key"
ON "requirement_categories"("projectId", "number");

ALTER TABLE "requirements"
ADD COLUMN "categoryId" UUID,
ADD COLUMN "sequenceNumber" INTEGER;

CREATE INDEX "requirements_projectId_categoryId_sequenceNumber_idx"
ON "requirements"("projectId", "categoryId", "sequenceNumber");

ALTER TABLE "requirement_categories"
ADD CONSTRAINT "requirement_categories_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "requirements"
ADD CONSTRAINT "requirements_categoryId_fkey"
FOREIGN KEY ("categoryId") REFERENCES "requirement_categories"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill one default category per project that already has requirements
INSERT INTO "requirement_categories" ("id", "projectId", "name", "number", "createdAt", "updatedAt")
SELECT (
  substr(md5(q."projectId"::text || ':general'), 1, 8) || '-' ||
  substr(md5(q."projectId"::text || ':general'), 9, 4) || '-' ||
  substr(md5(q."projectId"::text || ':general'), 13, 4) || '-' ||
  substr(md5(q."projectId"::text || ':general'), 17, 4) || '-' ||
  substr(md5(q."projectId"::text || ':general'), 21, 12)
)::uuid,
q."projectId", 'General', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM (
  SELECT DISTINCT r."projectId"
  FROM "requirements" r
) q;

-- Assign legacy requirements into the default category and derive sequence numbers by created order
WITH ranked AS (
  SELECT
    r."id" AS requirement_id,
    c."id" AS category_id,
    ROW_NUMBER() OVER (
      PARTITION BY r."projectId"
      ORDER BY r."createdAt" ASC, r."id" ASC
    ) AS seq
  FROM "requirements" r
  JOIN "requirement_categories" c
    ON c."projectId" = r."projectId"
   AND c."number" = 1
)
UPDATE "requirements" r
SET "categoryId" = ranked.category_id,
    "sequenceNumber" = ranked.seq
FROM ranked
WHERE r."id" = ranked.requirement_id;
