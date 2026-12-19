import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { PIPER_LENGTH_SCALE, PIPER_NOISE_SCALE } from "./engine";
import type { TtsVoiceId } from "./voices";

// Starting retention defaults (tune via env vars based on observed usage).
const DEFAULT_TTL_DAYS = 7;
const DEFAULT_MAX_MB = 500;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000; // at most once per hour
const STALE_TMP_MS = 10 * 60 * 1000;

const globalForTtsCache = globalThis as typeof globalThis & {
  __hearthTtsCacheLastPrunedAt?: number;
  __hearthTtsCachePruning?: Promise<void> | null;
};

export function getTtsCacheDir(): string {
  const configured = process.env.TTS_CACHE_DIR?.trim();
  return configured
    ? path.resolve(configured)
    : path.join(process.cwd(), "data", "tts-cache");
}

function getTtlMs(): number {
  const raw = Number(process.env.TTS_CACHE_TTL_DAYS);
  const days = Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_TTL_DAYS;
  return days * 24 * 60 * 60 * 1000;
}

function getMaxBytes(): number {
  const raw = Number(process.env.TTS_CACHE_MAX_MB);
  const mb = Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_MAX_MB;
  return mb * 1024 * 1024;
}

export function buildTtsCacheKey(
  messageId: string,
  voiceId: TtsVoiceId
): string {
  const payload = `${messageId}\0${voiceId}\0${PIPER_NOISE_SCALE}\0${PIPER_LENGTH_SCALE}`;
  return crypto.createHash("sha256").update(payload).digest("hex");
}

function getCacheFilePath(key: string): string {
  return path.join(getTtsCacheDir(), `${key}.wav`);
}

/**
 * Reads a cached WAV file if present and valid.
 * Any failure (ENOENT, permissions, corrupt/truncated file, disk error)
 * degrades gracefully to null so callers simply resynthesize.
 */
export async function getCachedTtsAudio(key: string): Promise<Buffer | null> {
  const filePath = getCacheFilePath(key);
  try {
    const data = await fs.readFile(filePath);
    if (data.byteLength < 44 || data.subarray(0, 4).toString("ascii") !== "RIFF") {
      return null;
    }

    // Touch mtime for TTL-since-last-played / LRU freshness (best-effort).
    const now = new Date();
    await fs.utimes(filePath, now, now).catch(() => {});

    return data;
  } catch {
    return null;
  }
}

/**
 * Atomically writes a WAV buffer to the disk cache (best-effort).
 * Never throws so cache write failures cannot fail a TTS response.
 */
export async function setCachedTtsAudio(
  key: string,
  wavBuffer: Buffer
): Promise<void> {
  const cacheDir = getTtsCacheDir();
  const targetPath = getCacheFilePath(key);
  const tempPath = `${targetPath}.${process.pid}.${crypto.randomBytes(4).toString("hex")}.tmp`;

  try {
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(tempPath, wavBuffer);
    await fs.rename(tempPath, targetPath);
  } catch (err) {
    await fs.unlink(tempPath).catch(() => {});
    console.warn("[tts-cache] Failed to write cached audio:", err);
    return;
  }

  schedulePruneIfDue();
}

function schedulePruneIfDue(): void {
  const now = Date.now();
  const lastPrunedAt = globalForTtsCache.__hearthTtsCacheLastPrunedAt ?? 0;
  if (globalForTtsCache.__hearthTtsCachePruning) return;
  if (now - lastPrunedAt < PRUNE_INTERVAL_MS) return;

  globalForTtsCache.__hearthTtsCacheLastPrunedAt = now;
  globalForTtsCache.__hearthTtsCachePruning = pruneTtsCache()
    .then(() => undefined)
    .catch((err) => {
      console.warn("[tts-cache] Prune failed:", err);
    })
    .finally(() => {
      globalForTtsCache.__hearthTtsCachePruning = null;
    });
}

/**
 * Removes expired entries (TTL-since-last-played based on mtime) and stale temp files,
 * then evicts oldest-mtime entries if total size exceeds max bytes.
 */
export async function pruneTtsCache(): Promise<{
  removedCount: number;
  remainingBytes: number;
}> {
  const cacheDir = getTtsCacheDir();
  let entries: string[];
  try {
    entries = await fs.readdir(cacheDir);
  } catch {
    return { removedCount: 0, remainingBytes: 0 };
  }

  const now = Date.now();
  const ttlMs = getTtlMs();
  const maxBytes = getMaxBytes();

  let removedCount = 0;
  const activeWavFiles: Array<{ filePath: string; size: number; mtimeMs: number }> = [];

  for (const name of entries) {
    const filePath = path.join(cacheDir, name);
    let stat;
    try {
      stat = await fs.stat(filePath);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;

    if (name.endsWith(".tmp")) {
      if (now - stat.mtimeMs > STALE_TMP_MS) {
        await fs.unlink(filePath).catch(() => {});
        removedCount++;
      }
      continue;
    }

    if (!name.endsWith(".wav")) continue;

    if (now - stat.mtimeMs > ttlMs) {
      await fs.unlink(filePath).catch(() => {});
      removedCount++;
      continue;
    }

    activeWavFiles.push({
      filePath,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    });
  }

  // Sort oldest-mtime first so least-recently-played files are evicted first.
  activeWavFiles.sort((a, b) => a.mtimeMs - b.mtimeMs);
  let remainingBytes = activeWavFiles.reduce((sum, f) => sum + f.size, 0);

  for (const file of activeWavFiles) {
    if (remainingBytes <= maxBytes) break;
    try {
      await fs.unlink(file.filePath);
      remainingBytes -= file.size;
      removedCount++;
    } catch {
      // Ignore individual unlink failures
    }
  }

  return { removedCount, remainingBytes };
}
