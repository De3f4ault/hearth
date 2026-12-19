#!/usr/bin/env node
/**
 * Refreshes MessageConcept.summary across existing rows using the upgraded
 * study-note prompt, head/tail excerpting, and verified lightweight chain:
 *   Google (gemini-3.5-flash-lite) -> Groq (qwen/qwen3.8-27b) -> OpenRouter (openai/gpt-4o-mini)
 *
 * Updates ONLY `MessageConcept.summary` — preserves the Concept tree, depth,
 * parentConceptId, and any manual rebases.
 *
 * Usage:
 *   node scripts/refresh-concept-summaries.mjs          # dry-run (first 5 rows)
 *   node scripts/refresh-concept-summaries.mjs --apply  # update all rows in SQLite
 */

import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

const apply = process.argv.includes("--apply");

// Minimal .env loader
const envPath = path.resolve(process.cwd(), ".env");
for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (!m) continue;
  const val = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = val;
}

const SYSTEM_PROMPT = `You are writing a concise study-note tooltip for a single turn inside a concept graph.

Summary Rules:
- Write 1-2 concise sentences (max 280 chars) as a study-note tooltip, NOT a log entry.
- Never start with "The user", "The assistant", or "This turn".
- Lead with the core takeaway or concrete mechanism from the answer, then explicitly connect it to the concept and its parent (why it branches here or what it unlocks).
- If the turn is a fallback or has little substance, summarize whatever concrete point was discussed without inventing facts.

Output JSON only:
{
  "summary": "Core takeaway first, connected to the active/parent concept."
}`;

function excerptMessage(content, headChars = 700, tailChars = 500) {
  if (!content) return "";
  const maxLen = headChars + tailChars;
  if (content.length <= maxLen) return content;
  return `${content.slice(0, headChars)}\n[...]\n${content.slice(-tailChars)}`;
}

function parseSummary(raw) {
  if (!raw) return null;
  const cleaned = raw
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const obj = JSON.parse(match[0]);
    const s = typeof obj.summary === "string" ? obj.summary.trim() : "";
    if (!s || s.length > 320) return null;
    if (/^(the user|the assistant|this turn)\b/i.test(s)) return null;
    return s;
  } catch {
    return null;
  }
}

async function callGoogle(prompt) {
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
  if (!key) return null;
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${key}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 280 },
    }),
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw new Error(`google HTTP ${res.status}`);
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
}

async function callOpenAICompat(url, apiKey, model, prompt) {
  if (!apiKey) return null;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 280,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`${model} HTTP ${res.status}`);
  const data = await res.json();
  return data?.choices?.[0]?.message?.content ?? null;
}

const PROVIDERS = [
  { label: "google/gemini-3.5-flash-lite", call: callGoogle },
  {
    label: "groq/qwen/qwen3.8-27b",
    call: (p) =>
      callOpenAICompat(
        "https://api.groq.com/openai/v1/chat/completions",
        process.env.GROQ_API_KEY?.trim(),
        "qwen/qwen3.8-27b",
        p
      ),
  },
  {
    label: "openrouter/openai/gpt-4o-mini",
    call: (p) =>
      callOpenAICompat(
        "https://openrouter.ai/api/v1/chat/completions",
        process.env.OPENROUTER_API_KEY?.trim(),
        "openai/gpt-4o-mini",
        p
      ),
  },
];

async function generateSummary(prompt) {
  for (const prov of PROVIDERS) {
    try {
      const raw = await prov.call(prompt);
      const parsed = parseSummary(raw);
      if (parsed) return { summary: parsed, provider: prov.label };
    } catch {
      continue;
    }
  }
  return null;
}

const dbPath = path.resolve(process.cwd(), "data/hearth.db");
const db = new DatabaseSync(dbPath);

const rows = db
  .prepare(
    `
    SELECT
      mc.messageId,
      mc.conceptId,
      mc.relation,
      mc.summary AS oldSummary,
      c.name AS conceptName,
      c.conversationId,
      p.name AS parentName,
      m.content AS userContent,
      (
        SELECT m2.content
        FROM Message m2
        WHERE m2.conversationId = c.conversationId
          AND m2.role = 'ASSISTANT'
          AND (m2.createdAt > m.createdAt OR (m2.createdAt = m.createdAt AND m2.id > m.id))
        ORDER BY m2.createdAt ASC, m2.id ASC
        LIMIT 1
      ) AS assistantContent
    FROM MessageConcept mc
    JOIN Concept c ON c.id = mc.conceptId
    LEFT JOIN Concept p ON p.id = c.parentConceptId
    JOIN Message m ON m.id = mc.messageId
    ORDER BY mc.createdAt ASC
    `
  )
  .all();

const targets = apply ? rows : rows.slice(0, 5);
console.log(
  `[refresh] Mode: ${apply ? "APPLY" : "DRY-RUN (sample 5)"} | rows=${targets.length}`
);

const updateStmt = apply
  ? db.prepare(
      "UPDATE MessageConcept SET summary = ? WHERE messageId = ? AND conceptId = ?"
    )
  : null;

let updated = 0;
let failed = 0;
const providerCounts = {};
const CONCURRENCY = 4;
let cursor = 0;

async function worker() {
  while (cursor < targets.length) {
    const idx = cursor++;
    const row = targets[idx];
    const prompt = [
      `Concept: ${row.conceptName}`,
      `Parent concept: ${row.parentName ?? "none (root)"}`,
      `Relation: ${row.relation}`,
      "",
      `User: ${(row.userContent ?? "").slice(0, 600)}`,
      "",
      `Assistant: ${excerptMessage(row.assistantContent ?? "", 700, 500)}`,
    ].join("\n");

    const result = await generateSummary(prompt);
    if (!result) {
      failed += 1;
      console.warn(`[refresh] FAILED ${row.messageId} (${row.conceptName})`);
      continue;
    }

    providerCounts[result.provider] =
      (providerCounts[result.provider] ?? 0) + 1;
    updated += 1;

    if (apply && updateStmt) {
      updateStmt.run(result.summary, row.messageId, row.conceptId);
    } else {
      console.log(
        `\n--- ${row.conceptName} [${row.relation}] (${result.provider}) ---`
      );
      console.log(`OLD: ${row.oldSummary}`);
      console.log(`NEW: ${result.summary}`);
    }

    if (apply && (updated + failed) % 20 === 0) {
      console.log(
        `[refresh] progress: ${updated + failed}/${targets.length} (ok=${updated}, fail=${failed})`
      );
    }
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
db.close();

console.log(
  `\n[refresh] Done. updated=${updated}, failed=${failed}, providers=${JSON.stringify(providerCounts)}`
);
