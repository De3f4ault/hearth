"use client";

import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";

interface ConversationSearchProps {
  value: string;
  onChange: (value: string) => void;
}

/**
 * Search input for filtering the conversation list.
 * The parent holds the raw state; useDeferredValue is applied in the parent
 * before filtering so this component stays a pure controlled input.
 */
export function ConversationSearch({ value, onChange }: ConversationSearchProps) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground" />
      <Input
        id="sidebar-conversation-search"
        type="text"
        role="searchbox"
        aria-label="Search conversations"
        placeholder="Search…"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-7 pl-7 pr-7 text-sm"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className="absolute top-1/2 right-2 -translate-y-1/2 text-muted-foreground hover:text-foreground focus:outline-none"
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
  );
}
