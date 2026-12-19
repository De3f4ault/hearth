import { stripMarkdownForPreview } from "@/lib/utils";

const LATEX_SYMBOLS: Record<string, string> = {
  alpha: "alpha",
  beta: "beta",
  gamma: "gamma",
  delta: "delta",
  epsilon: "epsilon",
  theta: "theta",
  lambda: "lambda",
  mu: "mu",
  pi: "pi",
  sigma: "sigma",
  tau: "tau",
  phi: "phi",
  omega: "omega",
  times: "times",
  cdot: "times",
  div: "divided by",
  pm: "plus or minus",
  approx: "approximately",
  neq: "not equal to",
  leq: "less than or equal to",
  geq: "greater than or equal to",
  le: "less than or equal to",
  ge: "greater than or equal to",
  to: "to",
  rightarrow: "to",
  infty: "infinity",
  sum: "sum",
  prod: "product",
};

function normalizeLatexForSpeech(expr: string): string {
  return expr
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, "$1 over $2")
    .replace(/\\sqrt\{([^{}]+)\}/g, "square root of $1")
    .replace(/\^2\b/g, " squared")
    .replace(/\^3\b/g, " cubed")
    .replace(/\^\{([^{}]+)\}/g, " to the power of $1")
    .replace(/_\{([^{}]+)\}/g, " $1")
    .replace(/\\([a-zA-Z]+)/g, (_, cmd: string) => {
      const mapped = LATEX_SYMBOLS[cmd];
      return mapped ? ` ${mapped} ` : " ";
    })
    .replace(/[{}]/g, " ")
    .replace(/=/g, " equals ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Prepares assistant markdown content for TTS by stripping formatting,
 * tables, and normalizing LaTeX math delimiters into speakable text.
 */
export function prepareTextForTts(markdown: string): string {
  const withoutTablesAndMath = markdown
    // Strip fenced code blocks completely so code-only messages are empty for TTS
    .replace(/```[\s\S]*?```/g, " ")
    // Remove markdown table separator rows like | --- | :---: |
    .replace(/^\s*\|?(?:\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?\s*$/gm, " ")
    // Replace remaining table pipes with pauses
    .replace(/\|/g, ", ")
    // Normalize block and inline LaTeX math into speakable phrases
    .replace(/\$\$([\s\S]*?)\$\$/g, (_, inner: string) =>
      ` ${normalizeLatexForSpeech(inner)} `
    )
    .replace(/\$([^$\n]+)\$/g, (_, inner: string) =>
      ` ${normalizeLatexForSpeech(inner)} `
    );

  return stripMarkdownForPreview(withoutTablesAndMath);
}

/**
 * Splits cleaned plain text into sentence-sized chunks (with a word-count cap
 * inherited from Kokoro's ~100-word stability limit; Piper tolerates longer
 * inputs as well, and keeping chunks bounded avoids oversized single passes).
 */
export function chunkIntoSentences(text: string, maxWords = 80): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];

  // Split on sentence-ending punctuation followed by whitespace
  const rawSentences = normalized
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const sentence of rawSentences) {
    const words = sentence.split(/\s+/);
    if (words.length <= maxWords) {
      chunks.push(sentence);
      continue;
    }

    for (let i = 0; i < words.length; i += maxWords) {
      const slice = words.slice(i, i + maxWords).join(" ").trim();
      if (slice) chunks.push(slice);
    }
  }

  return chunks;
}
