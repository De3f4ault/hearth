export function sanitizeNextPath(raw: unknown): string {
  if (
    typeof raw !== "string" ||
    !raw.startsWith("/") ||
    raw.startsWith("//") ||
    raw.includes("\\")
  ) {
    return "/chat";
  }
  return raw === "/login" ? "/chat" : raw;
}
