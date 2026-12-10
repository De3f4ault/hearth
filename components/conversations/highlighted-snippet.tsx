"use client";

import { Fragment } from "react";

interface HighlightedSnippetProps {
  text: string;
  className?: string;
}

/**
 * Safely renders FTS5 `[[match]]` markers using React elements (never dangerouslySetInnerHTML).
 */
export function HighlightedSnippet({ text, className }: HighlightedSnippetProps) {
  if (!text) return null;

  const parts = text.split(/(\[\[[\s\S]*?\]\])/g);

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (part.startsWith("[[") && part.endsWith("]]") && part.length > 4) {
          return (
            <mark
              key={idx}
              className="rounded-sm bg-primary/20 px-0.5 text-foreground"
            >
              {part.slice(2, -2)}
            </mark>
          );
        }
        return <Fragment key={idx}>{part}</Fragment>;
      })}
    </span>
  );
}
