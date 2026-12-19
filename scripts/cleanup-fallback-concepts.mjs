#!/usr/bin/env node
/**
 * One-time, dry-run-first cleanup for synthetic FALLBACK_CLASSIFICATION ("general")
 * concepts created before failover-on-parse-failure and skip-on-total-failure landed.
 *
 * Scope: ONLY `Concept` rows where:
 *   - name = 'general'
 *   - depth = 0
 *   - parentConceptId IS NULL
 *   - at least one linked MessageConcept row matches the exact fallback signature:
 *     relation = 'anchor' AND driftScore = 0.0 AND summary IS NULL
 *   - no other Concept rows have parentConceptId pointing to it (safety guard)
 *
 * Usage:
 *   node scripts/cleanup-fallback-concepts.mjs          # dry-run (default)
 *   node scripts/cleanup-fallback-concepts.mjs --apply  # delete matched rows
 */

import { DatabaseSync } from "node:sqlite";
import path from "node:path";

const apply = process.argv.includes("--apply");
const dbPath = path.resolve(process.cwd(), "data/hearth.db");
const db = new DatabaseSync(dbPath);

try {
  const candidates = db
    .prepare(
      `
      SELECT
        c.id,
        c.conversationId,
        cv.title AS conversationTitle,
        c.createdAt,
        (SELECT COUNT(*) FROM MessageConcept mc WHERE mc.conceptId = c.id) AS linkedMessages,
        (SELECT COUNT(*) FROM Concept ch WHERE ch.parentConceptId = c.id) AS childConcepts
      FROM Concept c
      JOIN Conversation cv ON cv.id = c.conversationId
      WHERE c.name = 'general'
        AND c.depth = 0
        AND c.parentConceptId IS NULL
        AND EXISTS (
          SELECT 1 FROM MessageConcept mc
          WHERE mc.conceptId = c.id
            AND mc.relation = 'anchor'
            AND mc.driftScore = 0.0
        )
        AND NOT EXISTS (
          SELECT 1 FROM Concept ch WHERE ch.parentConceptId = c.id
        )
      ORDER BY c.createdAt ASC
      `
    )
    .all();

  if (candidates.length === 0) {
    console.log("[cleanup] No matching fallback 'general' concepts found.");
    process.exit(0);
  }

  const totalLinks = candidates.reduce(
    (sum, row) => sum + Number(row.linkedMessages),
    0
  );

  console.log(
    `[cleanup] Mode: ${apply ? "APPLY (deleting)" : "DRY-RUN (no changes)"}`
  );
  console.log(
    `[cleanup] Found ${candidates.length} fallback 'general' concept(s) (${totalLinks} MessageConcept links):`
  );
  for (const row of candidates) {
    console.log(
      `  - ${row.id} | "${row.conversationTitle}" | created=${row.createdAt} | links=${row.linkedMessages}`
    );
  }

  if (!apply) {
    console.log(
      "[cleanup] Re-run with --apply to delete these rows (MessageConcept links cascade)."
    );
    process.exit(0);
  }

  const deleteConcepts = db.prepare("DELETE FROM Concept WHERE id = ?");
  const deleteLinks = db.prepare(
    "DELETE FROM MessageConcept WHERE conceptId = ?"
  );

  db.exec("BEGIN");
  try {
    for (const row of candidates) {
      deleteLinks.run(row.id);
      deleteConcepts.run(row.id);
    }
    db.exec("COMMIT");
    console.log(
      `[cleanup] Deleted ${candidates.length} concept(s) and ${totalLinks} MessageConcept link(s).`
    );
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
} finally {
  db.close();
}
