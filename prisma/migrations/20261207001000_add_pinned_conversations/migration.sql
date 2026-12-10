-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN "isPinned" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX "Conversation_isPinned_lastMessageAt_idx" ON "Conversation"("isPinned" DESC, "lastMessageAt" DESC);
