-- Add persisted depth column to Concept and backfill existing rows from parentConceptId tree.
ALTER TABLE "Concept" ADD COLUMN "depth" INTEGER NOT NULL DEFAULT 0;

WITH RECURSIVE concept_depths(id, depth) AS (
  SELECT id, 0 FROM "Concept" WHERE "parentConceptId" IS NULL
  UNION ALL
  SELECT c.id, cd.depth + 1
  FROM "Concept" c
  JOIN concept_depths cd ON c."parentConceptId" = cd.id
)
UPDATE "Concept"
SET "depth" = COALESCE(
  (SELECT cd.depth FROM concept_depths cd WHERE cd.id = "Concept".id),
  0
);
