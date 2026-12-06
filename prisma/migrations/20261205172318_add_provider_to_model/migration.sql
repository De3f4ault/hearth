-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Model" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'ollama',
    "family" TEXT,
    "parameterSize" TEXT,
    "quantizationLevel" TEXT,
    "size" BIGINT,
    "digest" TEXT,
    "capabilities" TEXT,
    "modifiedAt" DATETIME,
    "lastSyncedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Model" ("capabilities", "digest", "family", "id", "lastSyncedAt", "modifiedAt", "name", "parameterSize", "quantizationLevel", "size") SELECT "capabilities", "digest", "family", "id", "lastSyncedAt", "modifiedAt", "name", "parameterSize", "quantizationLevel", "size" FROM "Model";
DROP TABLE "Model";
ALTER TABLE "new_Model" RENAME TO "Model";
CREATE INDEX "Model_provider_idx" ON "Model"("provider");
CREATE UNIQUE INDEX "Model_provider_name_key" ON "Model"("provider", "name");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
