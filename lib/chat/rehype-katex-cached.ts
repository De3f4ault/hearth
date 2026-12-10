import katex from "katex";

interface HastText {
  type: "text";
  value: string;
}

interface HastElement {
  type: "element";
  tagName: string;
  properties?: Record<string, unknown>;
  children: HastNode[];
}

interface HastParent {
  type: string;
  children: HastNode[];
}

type HastNode = HastText | HastElement | HastParent;

type Element = HastElement;
type ElementContent = HastNode;
type Parent = HastParent;
type Root = HastParent;

const MAX_KATEX_CACHE = 300;
const htmlCache = new Map<string, string>();

function getCachedHtml(key: string): string | undefined {
  const hit = htmlCache.get(key);
  if (hit !== undefined) {
    htmlCache.delete(key);
    htmlCache.set(key, hit);
  }
  return hit;
}

function setCachedHtml(key: string, html: string): void {
  if (htmlCache.has(key)) {
    htmlCache.delete(key);
  } else if (htmlCache.size >= MAX_KATEX_CACHE) {
    const oldest = htmlCache.keys().next().value;
    if (oldest !== undefined) htmlCache.delete(oldest);
  }
  htmlCache.set(key, html);
}

function extractText(node: ElementContent): string {
  if (node.type === "text" && "value" in node && typeof node.value === "string") {
    return node.value;
  }
  if ("children" in node && Array.isArray(node.children)) {
    return node.children.map((c) => extractText(c)).join("");
  }
  return "";
}

function renderKatexHtmlCached(latex: string, displayMode: boolean): string {
  const cacheKey = `${displayMode ? "D" : "I"}:${latex}`;
  let html = getCachedHtml(cacheKey);
  if (html === undefined) {
    html = katex.renderToString(latex, {
      displayMode,
      output: "html",
      strict: false,
      throwOnError: false,
    });
    setCachedHtml(cacheKey, html);
  }
  return html;
}

function isElement(node: HastNode): node is HastElement {
  return node.type === "element" && "tagName" in node;
}

function visitAndTransformMath(node: Parent, grandParent: Parent | null): void {
  if (!("children" in node) || !Array.isArray(node.children)) return;

  for (let i = 0; i < node.children.length; i += 1) {
    const child = node.children[i];
    if (!isElement(child)) continue;

    const classes = Array.isArray(child.properties?.className)
      ? child.properties.className
      : [];
    const languageMath = classes.includes("language-math");
    const mathDisplay = classes.includes("math-display");
    const mathInline = classes.includes("math-inline");

    if (languageMath || mathDisplay || mathInline) {
      let displayMode = Boolean(mathDisplay);
      let target: Element = child;
      let targetParent: Parent = node;

      if (
        child.tagName === "code" &&
        languageMath &&
        node.type === "element" &&
        (node as Element).tagName === "pre" &&
        grandParent
      ) {
        target = node as Element;
        targetParent = grandParent;
        displayMode = true;
      }

      const latex = extractText(target);
      const html = renderKatexHtmlCached(latex, displayMode);
      const replacement: Element = {
        type: "element",
        tagName: "span",
        properties: {
          "data-katex-html": html,
          "data-katex-display": displayMode ? "true" : "false",
          "aria-label": latex,
        },
        children: [],
      };

      const idx = targetParent.children.indexOf(target);
      if (idx !== -1) {
        targetParent.children.splice(idx, 1, replacement);
        if (targetParent === grandParent) {
          return;
        }
      }
      continue;
    }

    visitAndTransformMath(child, node);
  }
}

/**
 * Memoized KaTeX rehype plugin with zero transitive HAST/unist dependencies:
 * - Targets HAST elements produced by `remark-math` (`math-display`, `math-inline`, `language-math`).
 * - Uses `output: "html"` + `throwOnError: false` in a single pass.
 * - Caches rendered KaTeX HTML in a bounded LRU map (300 entries).
 */
export function rehypeKatexCached() {
  return function transform(tree: Root) {
    visitAndTransformMath(tree, null);
  };
}
