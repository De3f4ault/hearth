import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Database from "better-sqlite3";
import { describe, it } from "node:test";

const migration = readFileSync(
  new URL("./20261211200500_add_workspaces/migration.sql", import.meta.url),
  "utf8"
);

function migratedDatabase() {
  const db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(`
    CREATE TABLE "Conversation" (
      "id" TEXT NOT NULL PRIMARY KEY,
      "model" TEXT NOT NULL
    );
    INSERT INTO "Conversation" ("id", "model") VALUES ('legacy', 'model-a');
  `);
  db.exec(migration);
  return db;
}

describe("add workspaces migration", () => {
  it("leaves existing conversations unassigned and allows nullable associations", () => {
    const db = migratedDatabase();
    try {
      const legacy = db
        .prepare('SELECT "workspaceId" FROM "Conversation" WHERE "id" = ?')
        .get("legacy");
      assert.deepEqual(legacy, { workspaceId: null });

      db.prepare(
        'INSERT INTO "Conversation" ("id", "model") VALUES (?, ?)'
      ).run("unassigned", "model-b");
      const unassigned = db
        .prepare('SELECT "workspaceId" FROM "Conversation" WHERE "id" = ?')
        .get("unassigned");
      assert.deepEqual(unassigned, { workspaceId: null });
    } finally {
      db.close();
    }
  });

  it("unassigns conversations without deleting them when a workspace is deleted", () => {
    const db = migratedDatabase();
    try {
      db.prepare(
        'INSERT INTO "Workspace" ("id", "name", "updatedAt") VALUES (?, ?, ?)'
      ).run("workspace-1", "Research", new Date().toISOString());
      db.prepare(
        'UPDATE "Conversation" SET "workspaceId" = ? WHERE "id" = ?'
      ).run("workspace-1", "legacy");

      db.prepare('DELETE FROM "Workspace" WHERE "id" = ?').run("workspace-1");

      assert.deepEqual(
        db.prepare('SELECT "id", "workspaceId" FROM "Conversation"').all(),
        [{ id: "legacy", workspaceId: null }]
      );
      assert.equal(
        db.prepare('SELECT COUNT(*) AS count FROM "Workspace"').get().count,
        0
      );
    } finally {
      db.close();
    }
  });
});
