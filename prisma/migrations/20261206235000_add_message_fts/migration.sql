-- FTS5 virtual table indexing Message.content with unicode61 tokenizer
CREATE VIRTUAL TABLE IF NOT EXISTS "Message_fts" USING fts5(
  content,
  conversationId UNINDEXED,
  id UNINDEXED,
  tokenize='unicode61 remove_diacritics 2'
);

-- Backfill existing messages
INSERT INTO "Message_fts"(id, conversationId, content)
SELECT id, conversationId, content FROM "Message";

-- Keep Message_fts synchronized on INSERT, UPDATE, DELETE
CREATE TRIGGER IF NOT EXISTS "Message_fts_ai" AFTER INSERT ON "Message" BEGIN
  INSERT INTO "Message_fts"(id, conversationId, content)
  VALUES (new.id, new.conversationId, new.content);
END;

CREATE TRIGGER IF NOT EXISTS "Message_fts_au" AFTER UPDATE OF content, conversationId ON "Message" BEGIN
  DELETE FROM "Message_fts" WHERE id = old.id;
  INSERT INTO "Message_fts"(id, conversationId, content)
  VALUES (new.id, new.conversationId, new.content);
END;

CREATE TRIGGER IF NOT EXISTS "Message_fts_ad" AFTER DELETE ON "Message" BEGIN
  DELETE FROM "Message_fts" WHERE id = old.id;
END;
