"use client";

const DRAFT_PREFIX = "hearth:draft:";
const BRANCH_PREFIX = "hearth:branch:";
const SCROLL_PREFIX = "hearth:scroll:";
const LAST_USED_MODEL_KEY = "hearth:lastUsedModel";
const RECENT_MODELS_KEY = "hearth:recentModels";
const MAX_RECENT_MODELS = 5;

function safeGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore quota or private-browsing storage errors.
  }
}

function safeRemove(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage errors.
  }
}

export function getDraft(conversationId?: string | null): string {
  return safeGet(`${DRAFT_PREFIX}${conversationId || "new"}`) ?? "";
}

export function setDraft(conversationId: string | null | undefined, text: string): void {
  const key = `${DRAFT_PREFIX}${conversationId || "new"}`;
  if (!text.trim()) {
    safeRemove(key);
    return;
  }
  safeSet(key, text);
}

export function clearDraft(conversationId?: string | null): void {
  safeRemove(`${DRAFT_PREFIX}${conversationId || "new"}`);
}

export function getLastUsedModel(): string | null {
  return safeGet(LAST_USED_MODEL_KEY);
}

export function recordUsedModel(modelName: string): void {
  if (!modelName) return;
  safeSet(LAST_USED_MODEL_KEY, modelName);
  const current = getRecentModels().filter((m) => m !== modelName);
  current.unshift(modelName);
  safeSet(RECENT_MODELS_KEY, JSON.stringify(current.slice(0, MAX_RECENT_MODELS)));
}

export function getRecentModels(): string[] {
  const raw = safeGet(RECENT_MODELS_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

export function getSavedBranchPosition(conversationId: string): string | null {
  return safeGet(`${BRANCH_PREFIX}${conversationId}`);
}

export function saveBranchPosition(conversationId: string, leafId: string): void {
  if (!conversationId || !leafId) return;
  safeSet(`${BRANCH_PREFIX}${conversationId}`, leafId);
}

export function clearBranchPosition(conversationId: string): void {
  safeRemove(`${BRANCH_PREFIX}${conversationId}`);
}

export function getScrollPosition(conversationId: string): number | null {
  if (!conversationId) return null;
  const raw = safeGet(`${SCROLL_PREFIX}${conversationId}`);
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export function saveScrollPosition(
  conversationId: string,
  scrollTop: number
): void {
  if (!conversationId || !Number.isFinite(scrollTop) || scrollTop < 0) return;
  safeSet(`${SCROLL_PREFIX}${conversationId}`, String(Math.round(scrollTop)));
}

export function clearScrollPosition(conversationId: string): void {
  if (!conversationId) return;
  safeRemove(`${SCROLL_PREFIX}${conversationId}`);
}
