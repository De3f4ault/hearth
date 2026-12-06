-- CreateTable
CREATE TABLE "ProviderUsage" (
    "provider" TEXT NOT NULL PRIMARY KEY,
    "remainingRequests" INTEGER,
    "remainingTokens" INTEGER,
    "limitRemaining" REAL,
    "usageDaily" REAL,
    "lastUpdatedAt" DATETIME NOT NULL
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Conversation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "title" TEXT NOT NULL DEFAULT 'New Chat',
    "titleSource" TEXT NOT NULL DEFAULT 'AUTO',
    "model" TEXT NOT NULL,
    "systemPrompt" TEXT,
    "parameters" TEXT,
    "activeLeafId" TEXT,
    "lastMessageAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Conversation" ("activeLeafId", "createdAt", "id", "model", "parameters", "systemPrompt", "title", "titleSource", "updatedAt") SELECT "activeLeafId", "createdAt", "id", "model", "parameters", "systemPrompt", "title", "titleSource", "updatedAt" FROM "Conversation";
DROP TABLE "Conversation";
ALTER TABLE "new_Conversation" RENAME TO "Conversation";
CREATE INDEX "Conversation_updatedAt_idx" ON "Conversation"("updatedAt" DESC);
CREATE INDEX "Conversation_lastMessageAt_idx" ON "Conversation"("lastMessageAt" DESC);
UPDATE "Conversation" SET "lastMessageAt" = COALESCE((SELECT MAX("createdAt") FROM "Message" WHERE "Message"."conversationId" = "Conversation"."id"), "updatedAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
