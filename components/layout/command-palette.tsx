"use client";

import {
  Boxes,
  Cpu,
  LogOut,
  MessageSquare,
  Moon,
  Settings,
  SquarePen,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { HighlightedSnippet } from "@/components/conversations/highlighted-snippet";
import { Badge } from "@/components/ui/badge";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
  CommandShortcut,
} from "@/components/ui/command";
import { useConversations } from "@/hooks/use-conversations";
import { useModels } from "@/hooks/use-models";
import { useSettings } from "@/hooks/use-settings";
import { recordUsedModel } from "@/lib/chat/qol-storage";
import type { SearchConversationHit } from "@/lib/db/search";
import type { ApiResponse } from "@/types/api";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  authEnabled: boolean;
}

export function CommandPalette({
  open,
  onOpenChange,
  authEnabled,
}: CommandPaletteProps) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const { settings, updateSettings } = useSettings();
  const { conversations } = useConversations();
  const { models } = useModels();
  const [query, setQuery] = useState("");
  const [ftsHits, setFtsHits] = useState<SearchConversationHit[]>([]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setFtsHits([]);
      return;
    }
  }, [open]);

  useEffect(() => {
    const trimmed = query.trim();
    if (!open || trimmed.length < 2) {
      setFtsHits([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
        signal: controller.signal,
        cache: "no-store",
      })
        .then(async (res) => {
          if (!res.ok) return;
          const body = (await res.json()) as ApiResponse<{
            results: SearchConversationHit[];
          }>;
          if (body.ok) {
            setFtsHits(body.data.results);
          }
        })
        .catch(() => {});
    }, 200);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [open, query]);

  const ftsByConvId = new Map(ftsHits.map((h) => [h.conversationId, h]));

  function runAndClose(fn: () => void) {
    onOpenChange(false);
    fn();
  }

  async function handleToggleTheme() {
    const current = settings.theme ?? theme ?? "system";
    const next =
      current === "system" ? "dark" : current === "dark" ? "light" : "system";
    setTheme(next);
    const res = await updateSettings({ theme: next });
    if (!res.ok) {
      setTheme(current);
      toast.error(res.error);
    }
  }

  async function handleLogout() {
    onOpenChange(false);
    const res = await fetch("/api/auth/logout", { method: "POST" }).catch(
      () => null
    );
    if (!res?.ok) {
      toast.error("Failed to sign out");
      return;
    }
    router.replace("/login");
    router.refresh();
  }

  // Merge title-cached conversations and any FTS5 message hits not already at top.
  const mergedConversations = [
    ...ftsHits.map((hit) => ({
      id: hit.conversationId,
      title: hit.title,
      snippet: hit.snippet,
    })),
    ...conversations
      .filter((c) => !ftsByConvId.has(c.id))
      .slice(0, 20)
      .map((c) => ({
        id: c.id,
        title: c.title,
        snippet: "",
      })),
  ];

  return (
    <CommandDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Command Palette"
      description="Search conversations, models, or run quick actions."
    >
      <CommandInput
        placeholder="Search conversations, models, or actions…"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        <CommandEmpty>No matching results.</CommandEmpty>

        <CommandGroup heading="Actions">
          <CommandItem
            value="action new chat"
            onSelect={() => runAndClose(() => router.push("/chat"))}
          >
            <SquarePen className="size-4" />
            <span>New Chat</span>
            <CommandShortcut>⌘N</CommandShortcut>
          </CommandItem>
          <CommandItem
            value="action toggle theme dark light system"
            onSelect={() => runAndClose(() => void handleToggleTheme())}
          >
            <Moon className="size-4" />
            <span>Toggle Theme</span>
          </CommandItem>
          <CommandItem
            value="action open models"
            onSelect={() => runAndClose(() => router.push("/models"))}
          >
            <Boxes className="size-4" />
            <span>Open Models</span>
          </CommandItem>
          <CommandItem
            value="action open settings"
            onSelect={() => runAndClose(() => router.push("/settings"))}
          >
            <Settings className="size-4" />
            <span>Open Settings</span>
          </CommandItem>
          {authEnabled ? (
            <CommandItem
              value="action log out sign out"
              onSelect={() => void handleLogout()}
            >
              <LogOut className="size-4" />
              <span>Log out</span>
            </CommandItem>
          ) : null}
        </CommandGroup>

        <CommandSeparator />

        <CommandGroup heading="Conversations">
          {mergedConversations.map((conv) => (
            <CommandItem
              key={conv.id}
              value={`conv ${conv.title} ${conv.snippet} ${conv.id}`}
              onSelect={() =>
                runAndClose(() => router.push(`/chat/${conv.id}`))
              }
            >
              <MessageSquare className="size-4 shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate">{conv.title}</span>
                {conv.snippet ? (
                  <HighlightedSnippet
                    text={conv.snippet}
                    className="truncate text-[11px] text-muted-foreground"
                  />
                ) : null}
              </div>
            </CommandItem>
          ))}
        </CommandGroup>

        {models.length > 0 ? (
          <>
            <CommandSeparator />
            <CommandGroup heading="Models (Start New Chat)">
              {models.map((m) => (
                <CommandItem
                  key={`${m.provider}:${m.name}`}
                  value={`model ${m.name} ${m.provider}`}
                  onSelect={() =>
                    runAndClose(() => {
                      recordUsedModel(m.name);
                      router.push("/chat");
                      toast.success(`Selected ${m.name}`);
                    })
                  }
                >
                  <Cpu className="size-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate font-mono text-xs">
                    {m.name}
                  </span>
                  <Badge variant="outline" className="text-[10px]">
                    {m.provider}
                  </Badge>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : null}
      </CommandList>
    </CommandDialog>
  );
}
