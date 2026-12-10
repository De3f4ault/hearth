/**
 * Binary-searches rendered `[data-message-id]` DOM nodes by `getBoundingClientRect()`
 * to find the first message whose bottom is below the scroll container's top edge.
 */
export function findTopVisibleMessageId(container: HTMLElement): string | null {
  const nodes = container.querySelectorAll<HTMLElement>("[data-message-id]");
  if (nodes.length === 0) return null;

  const containerTop = container.getBoundingClientRect().top;
  let lo = 0;
  let hi = nodes.length - 1;
  let best = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const rect = nodes[mid].getBoundingClientRect();
    if (rect.bottom >= containerTop + 16) {
      best = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  return nodes[best]?.getAttribute("data-message-id") ?? null;
}
