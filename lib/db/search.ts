import { prisma } from "./prisma";

export interface SearchConversationHit {
  conversationId: string;
  title: string;
  model: string;
  lastMessageAt: string;
  snippet: string;
}

interface RawSearchRow {
  conversationId: string;
  title: string;
  model: string;
  lastMessageAt: string | number | Date;
  snippet: string;
  rank: number;
}

/**
 * Converts user input into a safe FTS5 MATCH expression by quoting every
 * whitespace-delimited token as a prefix query (`"token"* AND ...`).
 * Prevents syntax errors on punctuation like `:`, `-`, `.`, or quotes.
 */
export function buildFtsMatchQuery(raw: string): string | null {
  const tokens = raw
    .trim()
    .split(/\s+/)
    .map((t) => t.replace(/"/g, '""').trim())
    .filter((t) => t.length > 0);

  if (tokens.length === 0) return null;
  return tokens.map((t) => `"${t}"*`).join(" AND ");
}

function toIsoString(value: string | number | Date): string {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "number") return new Date(value).toISOString();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? String(value) : parsed.toISOString();
}

export async function searchConversationsFts(
  rawQuery: string,
  limit = 25
): Promise<SearchConversationHit[]> {
  const matchExpr = buildFtsMatchQuery(rawQuery);
  if (!matchExpr) return [];

  const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));

  const rows = await prisma.$queryRaw<RawSearchRow[]>`
    WITH hits AS (
      SELECT
        "Message_fts".conversationId AS conversationId,
        snippet("Message_fts", 0, '[[', ']]', '…', 12) AS snippet,
        bm25("Message_fts") AS rank
      FROM "Message_fts"
      WHERE "Message_fts" MATCH ${matchExpr}
    ),
    ranked AS (
      SELECT
        conversationId,
        snippet,
        rank,
        ROW_NUMBER() OVER (PARTITION BY conversationId ORDER BY rank ASC) AS rn
      FROM hits
    )
    SELECT
      c.id AS conversationId,
      c.title AS title,
      c.model AS model,
      c.lastMessageAt AS lastMessageAt,
      r.snippet AS snippet,
      r.rank AS rank
    FROM ranked r
    INNER JOIN "Conversation" c ON c.id = r.conversationId
    WHERE r.rn = 1
    ORDER BY r.rank ASC, c.lastMessageAt DESC
    LIMIT ${safeLimit}
  `;

  return rows.map((row) => ({
    conversationId: row.conversationId,
    title: row.title,
    model: row.model,
    lastMessageAt: toIsoString(row.lastMessageAt),
    snippet: row.snippet ?? "",
  }));
}
