"use client";

import { Chat } from "@ai-sdk/react";
import { DefaultChatTransport, type UIMessage } from "ai";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import type { MessageDisplayMeta } from "@/components/chat/message-bubble";
import { useConversations } from "@/hooks/use-conversations";
import { toUiMessagesAndMeta } from "@/lib/chat/hydrate";
import {
  extractMessageParts,
  stripReasoningFromMessages,
} from "@/lib/ai/stream";
import { authFetch, isAuthRedirectPending } from "@/lib/api-client";
import type { TitleSource } from "@/lib/generated/prisma/enums";
import type { ApiResponse } from "@/types/api";
import type { SerializedConversation, SerializedMessage } from "@/types/chat";

const IDLE_EVICTION_MS = 5 * 60 * 1000;

function deriveAutoTitle(rawPrompt: string): string {
  const firstLine =
    rawPrompt
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "New Chat";

  const collapsed = firstLine.replace(/\s+/g, " ");
  return collapsed.length > 50
    ? `${collapsed.slice(0, 50).trimEnd()}…`
    : collapsed;
}

function getConversationIdFromPath(pathname: string | null): string | null {
  if (!pathname) return null;
  const match = pathname.match(/^\/chat\/([^/]+)$/);
  return match ? match[1] : null;
}

export interface ChatEntry {
  chat: Chat<UIMessage>;
  activeConvId: string | undefined;
  persistedModel: string;
  selectedModel: string;
  titleSource: TitleSource;
  pendingNavigationId: string | null;
  messageMetaById: Record<string, MessageDisplayMeta>;
  listeners: Set<() => void>;
}

interface GetOrCreateChatOptions {
  key: string;
  conversation?: SerializedConversation;
  initialMessages: UIMessage[];
  initialMessageMeta: Record<string, MessageDisplayMeta>;
  selectedModel: string;
}

interface ActiveGenerationsContextValue {
  getOrCreateChat: (opts: GetOrCreateChatOptions) => ChatEntry;
  promoteChat: (tempKey: string, conversation: SerializedConversation) => void;
  setEntrySelectedModel: (key: string, model: string) => void;
  syncEntryMeta: (
    key: string,
    metaById: Record<string, MessageDisplayMeta>
  ) => void;
  stopStream: (key: string, reason?: string) => Promise<void>;
  abortAll: () => Promise<number>;
  requestAiRename: (conversationId: string, previousTitle: string) => void;
  isAiRenamingConversation: (conversationId: string) => boolean;
  activeGenerationCount: number;
}

const ActiveGenerationsContext =
  createContext<ActiveGenerationsContextValue | null>(null);

export function ActiveGenerationsProvider({
  children,
}: {
  children: ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { conversations, mutateConversations } = useConversations();

  const chatsRef = useRef<Map<string, ChatEntry>>(new Map());
  const evictionTimersRef = useRef<
    Map<string, ReturnType<typeof setTimeout>>
  >(new Map());

  const activeConvIdFromPath = getConversationIdFromPath(pathname);
  const activeConvIdRef = useRef<string | null>(activeConvIdFromPath);
  activeConvIdRef.current = activeConvIdFromPath;

  const conversationsRef = useRef(conversations);
  conversationsRef.current = conversations;

  const pendingStopReasonRef = useRef<Map<string, string>>(new Map());
  const activeTitlePollsRef = useRef<Set<string>>(new Set());
  const [, setTitlePollTick] = useState(0);
  const isPageUnloadingRef = useRef(false);

  useEffect(() => {
    const handleBeforeUnload = () => {
      isPageUnloadingRef.current = true;
    };
    const handlePageShow = () => {
      isPageUnloadingRef.current = false;
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    window.addEventListener("pageshow", handlePageShow);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, []);

  const notifyEntryListeners = useCallback((entry: ChatEntry) => {
    for (const listener of entry.listeners) {
      listener();
    }
  }, []);

  const [activeGenerationCount, setActiveGenerationCount] = useState(0);

  const recomputeActiveCount = useCallback(() => {
    let count = 0;
    for (const entry of chatsRef.current.values()) {
      if (
        entry.chat.status === "streaming" ||
        entry.chat.status === "submitted"
      ) {
        count++;
      }
    }
    setActiveGenerationCount(count);
  }, []);

  const clearEvictionTimer = useCallback((key: string) => {
    const existing = evictionTimersRef.current.get(key);
    if (existing) {
      clearTimeout(existing);
      evictionTimersRef.current.delete(key);
    }
  }, []);

  const scheduleEviction = useCallback(
    (key: string) => {
      clearEvictionTimer(key);
      const entry = chatsRef.current.get(key);
      if (!entry) return;
      if (key === activeConvIdRef.current) return;
      if (
        entry.chat.status === "streaming" ||
        entry.chat.status === "submitted"
      ) {
        return;
      }

      const timer = setTimeout(() => {
        evictionTimersRef.current.delete(key);
        const current = chatsRef.current.get(key);
        if (!current) return;
        if (key === activeConvIdRef.current) return;
        if (
          current.chat.status === "streaming" ||
          current.chat.status === "submitted"
        ) {
          return;
        }
        chatsRef.current.delete(key);
      }, IDLE_EVICTION_MS);

      evictionTimersRef.current.set(key, timer);
    },
    [clearEvictionTimer]
  );

  // When active route changes, cancel eviction for the newly active chat and
  // schedule 5-minute idle eviction for settled inactive chats.
  useEffect(() => {
    if (activeConvIdFromPath) {
      clearEvictionTimer(activeConvIdFromPath);
    }

    for (const [key, entry] of chatsRef.current.entries()) {
      if (key === activeConvIdFromPath) continue;
      if (entry.chat.status === "ready" || entry.chat.status === "error") {
        if (!evictionTimersRef.current.has(key)) {
          scheduleEviction(key);
        }
      }
    }
  }, [activeConvIdFromPath, clearEvictionTimer, scheduleEviction]);

  useEffect(() => {
    const timers = evictionTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const pollForTitleChange = useCallback(
    async (
      convId: string,
      previousTitle: string,
      options?: { silent?: boolean }
    ) => {
      const delays = [1000, 2000, 3000, 5000, 8000];
      try {
        for (const delay of delays) {
          await new Promise((r) => setTimeout(r, delay));
          if (isPageUnloadingRef.current) return;
          const updatedList = await mutateConversations();
          const current =
            updatedList?.find((c) => c.id === convId) ??
            conversationsRef.current.find((c) => c.id === convId);
          if (
            current &&
            current.title !== previousTitle &&
            current.titleSource === "USER"
          ) {
            if (!options?.silent) {
              toast.success(`Renamed to "${current.title}"`);
            }
            return;
          }
        }
      } finally {
        activeTitlePollsRef.current.delete(convId);
        setTitlePollTick((t) => t + 1);
        try {
          const raw = sessionStorage.getItem("hearth:pendingTitlePolls");
          if (raw) {
            const parsed = JSON.parse(raw) as Record<
              string,
              { previousTitle: string; startedAt: number }
            >;
            delete parsed[convId];
            sessionStorage.setItem(
              "hearth:pendingTitlePolls",
              JSON.stringify(parsed)
            );
          }
        } catch {
          // Ignore storage errors.
        }
      }
    },
    [mutateConversations]
  );

  const maybeAutoTitle = useCallback(
    async (entry: ChatEntry, activeId: string, allMessages: UIMessage[]) => {
      const cached = conversationsRef.current?.find((c) => c.id === activeId);
      const effectiveSource = cached?.titleSource ?? entry.titleSource;
      if (effectiveSource !== "AUTO") return;

      const firstUser = allMessages.find((m) => m.role === "user");
      const promptText = firstUser
        ? extractMessageParts(firstUser.parts).text
        : "";
      if (!promptText) return;

      const derivedTitle = deriveAutoTitle(promptText);
      entry.titleSource = "USER";

      await mutateConversations(
        (prev) =>
          prev?.map((c) =>
            c.id === activeId
              ? { ...c, title: derivedTitle, titleSource: "USER" }
              : c
          ),
        { revalidate: false }
      );

      await fetch(`/api/conversations/${activeId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: derivedTitle,
          titleSource: "USER",
        }),
      }).catch(() => {});

      if (!activeTitlePollsRef.current.has(activeId)) {
        activeTitlePollsRef.current.add(activeId);
        void fetch(`/api/conversations/${activeId}/title`, { method: "POST" })
          .then((res) => {
            if (res.ok) {
              void pollForTitleChange(activeId, derivedTitle, { silent: true });
            } else {
              activeTitlePollsRef.current.delete(activeId);
            }
          })
          .catch(() => {
            activeTitlePollsRef.current.delete(activeId);
          });
      }
    },
    [mutateConversations, pollForTitleChange]
  );

  const getOrCreateChat = useCallback(
    ({
      key,
      conversation,
      initialMessages,
      initialMessageMeta,
      selectedModel,
    }: GetOrCreateChatOptions): ChatEntry => {
      clearEvictionTimer(key);

      const existing = chatsRef.current.get(key);
      if (existing) {
        // Return the live Chat instance directly — ignore initialMessages so
        // in-flight or recently completed streams are never clobbered.
        return existing;
      }

      const entry: ChatEntry = {
        chat: null as unknown as Chat<UIMessage>,
        activeConvId: conversation?.id,
        persistedModel: conversation?.model ?? "",
        selectedModel,
        titleSource: conversation?.titleSource ?? "AUTO",
        pendingNavigationId: null,
        messageMetaById: { ...initialMessageMeta },
        listeners: new Set(),
      };

      const transport = new DefaultChatTransport({
        api: "/api/chat",
        fetch: authFetch,
        prepareSendMessagesRequest: ({
          id,
          messages,
          trigger,
          messageId,
          body,
        }) => ({
          body: {
            ...body,
            id: entry.activeConvId ?? id,
            messages: stripReasoningFromMessages(messages),
            trigger,
            messageId,
          },
        }),
      });

      const chat = new Chat<UIMessage>({
        id: conversation?.id ?? key,
        messages: initialMessages,
        transport,
        onError: (err) => {
          if (isPageUnloadingRef.current || isAuthRedirectPending()) return;
          toast.error(err.message || "Failed to generate response");
          recomputeActiveCount();
        },
        onFinish: async ({
          message,
          messages: allMessages,
          isAbort,
          isDisconnect,
          isError,
        }) => {
          if (isPageUnloadingRef.current) return;
          const activeId = entry.activeConvId;
          const wasAborted = isAbort || isDisconnect;
          const didCompleteCleanly = !wasAborted && !isError;
          const recordedStopReason = activeId
            ? pendingStopReasonRef.current.get(activeId)
            : undefined;
          if (activeId) {
            pendingStopReasonRef.current.delete(activeId);
          }

          if (message?.id) {
            entry.messageMetaById = {
              ...entry.messageMetaById,
              [message.id]: {
                ...entry.messageMetaById[message.id],
                model: entry.selectedModel || entry.messageMetaById[message.id]?.model,
                status: wasAborted
                  ? "ABORTED"
                  : isError
                    ? "ERROR"
                    : "COMPLETE",
                errorMessage: isError ? "Generation failed." : null,
                stopReason: wasAborted
                  ? (recordedStopReason ?? "Cancelled by user")
                  : null,
                updatedAt: new Date().toISOString(),
              },
            };
            notifyEntryListeners(entry);
          }

          if (activeId) {
            await maybeAutoTitle(entry, activeId, allMessages);

            if (
              didCompleteCleanly &&
              entry.selectedModel &&
              entry.persistedModel &&
              entry.selectedModel !== entry.persistedModel
            ) {
              const nextModel = entry.selectedModel;
              entry.persistedModel = nextModel;
              await fetch(`/api/conversations/${activeId}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ model: nextModel }),
              }).catch(() => {});
            }

            await mutateConversations(
              (prev) =>
                prev?.map((c) =>
                  c.id === activeId ? { ...c, hasStreamingMessage: false } : c
                ),
              { revalidate: true }
            );

            // Sync authoritative DB metadata (branchInfo, parentId, stopReason, tokens).
            try {
              const res = await fetch(`/api/conversations/${activeId}`, {
                cache: "no-store",
              });
              if (res.ok) {
                const body = (await res.json()) as ApiResponse<{
                  conversation: SerializedConversation;
                  messages: SerializedMessage[];
                }>;
                if (body.ok) {
                  const { uiMessages, metaById } = toUiMessagesAndMeta(
                    body.data.messages
                  );
                  entry.messageMetaById = {
                    ...entry.messageMetaById,
                    ...metaById,
                  };
                  // Also sync message IDs so subsequent edits/regenerations use real DB IDs.
                  if (uiMessages.length === entry.chat.messages.length) {
                    entry.chat.messages = uiMessages;
                  }
                  notifyEntryListeners(entry);
                }
              }
            } catch {
              // Non-fatal: DB metadata will hydrate on next navigation.
            }
          }

          recomputeActiveCount();

          if (entry.pendingNavigationId) {
            const targetId = entry.pendingNavigationId;
            entry.pendingNavigationId = null;
            // Only replace the URL if the user is still on /chat; do not hijack
            // navigation if they already switched to /models or another chat.
            if (
              typeof window !== "undefined" &&
              window.location.pathname === "/chat"
            ) {
              router.replace(`/chat/${targetId}`);
            }
          }

          const mapKey = entry.activeConvId ?? key;
          scheduleEviction(mapKey);
        },
      });

      chat["~registerStatusCallback"](() => {
        recomputeActiveCount();
      });

      entry.chat = chat;
      chatsRef.current.set(key, entry);
      return entry;
    },
    [
      clearEvictionTimer,
      maybeAutoTitle,
      mutateConversations,
      notifyEntryListeners,
      recomputeActiveCount,
      router,
      scheduleEviction,
    ]
  );

  const promoteChat = useCallback(
    (tempKey: string, conversation: SerializedConversation) => {
      const entry = chatsRef.current.get(tempKey);
      if (!entry) return;

      clearEvictionTimer(tempKey);
      clearEvictionTimer(conversation.id);

      entry.activeConvId = conversation.id;
      entry.persistedModel = conversation.model;
      entry.titleSource = conversation.titleSource;
      entry.pendingNavigationId = conversation.id;

      chatsRef.current.delete(tempKey);
      chatsRef.current.set(conversation.id, entry);
    },
    [clearEvictionTimer]
  );

  const setEntrySelectedModel = useCallback((key: string, model: string) => {
    const entry = chatsRef.current.get(key);
    if (entry) {
      entry.selectedModel = model;
    }
  }, []);

  const syncEntryMeta = useCallback(
    (key: string, metaById: Record<string, MessageDisplayMeta>) => {
      const entry = chatsRef.current.get(key);
      if (!entry) return;
      entry.messageMetaById = metaById;
      notifyEntryListeners(entry);
    },
    [notifyEntryListeners]
  );

  const stopStream = useCallback(
    async (key: string, reason = "Cancelled by user") => {
      const entry = chatsRef.current.get(key);
      const convId = entry?.activeConvId ?? key;
      pendingStopReasonRef.current.set(convId, reason);

      await fetch(`/api/chat/${convId}/stop`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      }).catch(() => {});

      if (entry) {
        await Promise.resolve(entry.chat.stop());
      }
      recomputeActiveCount();
    },
    [recomputeActiveCount]
  );

  const abortAll = useCallback(async (): Promise<number> => {
    const stopPromises: Promise<void>[] = [];
    const stoppedIds: string[] = [];

    for (const entry of chatsRef.current.values()) {
      if (
        entry.chat.status === "streaming" ||
        entry.chat.status === "submitted"
      ) {
        if (entry.activeConvId) {
          pendingStopReasonRef.current.set(
            entry.activeConvId,
            "Models unloaded"
          );
          stoppedIds.push(entry.activeConvId);
          stopPromises.push(
            fetch(`/api/chat/${entry.activeConvId}/stop`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ reason: "Models unloaded" }),
            })
              .then(() => undefined)
              .catch(() => {})
          );
        }
        stopPromises.push(Promise.resolve(entry.chat.stop()));
      }
    }

    await Promise.all(stopPromises);
    if (stoppedIds.length > 0) {
      await mutateConversations(
        (prev) =>
          prev?.map((c) =>
            stoppedIds.includes(c.id)
              ? { ...c, hasStreamingMessage: false }
              : c
          ),
        { revalidate: true }
      );
    }
    recomputeActiveCount();
    return stoppedIds.length;
  }, [mutateConversations, recomputeActiveCount]);

  // Resume any in-flight title polls after an F5 page reload.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem("hearth:pendingTitlePolls");
      if (!raw) return;
      const parsed = JSON.parse(raw) as Record<
        string,
        { previousTitle: string; startedAt: number }
      >;
      const now = Date.now();
      for (const [convId, info] of Object.entries(parsed)) {
        if (now - info.startedAt > 20_000) {
          delete parsed[convId];
          continue;
        }
        if (!activeTitlePollsRef.current.has(convId)) {
          activeTitlePollsRef.current.add(convId);
          void pollForTitleChange(convId, info.previousTitle);
        }
      }
      sessionStorage.setItem(
        "hearth:pendingTitlePolls",
        JSON.stringify(parsed)
      );
      setTitlePollTick((t) => t + 1);
    } catch {
      // Ignore storage errors.
    }
  }, [pollForTitleChange]);

  const requestAiRename = useCallback(
    (conversationId: string, previousTitle: string) => {
      if (activeTitlePollsRef.current.has(conversationId)) {
        toast.info("Already generating");
        return;
      }

      activeTitlePollsRef.current.add(conversationId);
      setTitlePollTick((t) => t + 1);

      try {
        const raw = sessionStorage.getItem("hearth:pendingTitlePolls");
        const parsed = raw
          ? (JSON.parse(raw) as Record<
              string,
              { previousTitle: string; startedAt: number }
            >)
          : {};
        parsed[conversationId] = { previousTitle, startedAt: Date.now() };
        sessionStorage.setItem(
          "hearth:pendingTitlePolls",
          JSON.stringify(parsed)
        );
      } catch {
        // Ignore storage errors.
      }

      void (async () => {
        try {
          const res = await fetch(
            `/api/conversations/${conversationId}/title`,
            { method: "POST" }
          );
          const json = (await res.json().catch(() => null)) as {
            ok?: boolean;
            data?: { status?: string };
            error?: { message?: string };
          } | null;

          if (!res.ok) {
            activeTitlePollsRef.current.delete(conversationId);
            setTitlePollTick((t) => t + 1);
            toast.error(json?.error?.message || `HTTP ${res.status}`);
            return;
          }

          if (json?.data?.status === "already_generating") {
            toast.info("Already generating");
          } else {
            toast.info("Generating title...");
          }

          void pollForTitleChange(conversationId, previousTitle);
        } catch (err) {
          if (isPageUnloadingRef.current) return;
          activeTitlePollsRef.current.delete(conversationId);
          setTitlePollTick((t) => t + 1);
          toast.error(
            err instanceof Error
              ? err.message
              : "Failed to start title generation"
          );
        }
      })();
    },
    [pollForTitleChange]
  );

  const isAiRenamingConversation = useCallback(
    (conversationId: string) => activeTitlePollsRef.current.has(conversationId),
    []
  );

  return (
    <ActiveGenerationsContext.Provider
      value={{
        getOrCreateChat,
        promoteChat,
        setEntrySelectedModel,
        syncEntryMeta,
        stopStream,
        abortAll,
        requestAiRename,
        isAiRenamingConversation,
        activeGenerationCount,
      }}
    >
      {children}
    </ActiveGenerationsContext.Provider>
  );
}

export function useActiveGenerations(): ActiveGenerationsContextValue {
  const ctx = useContext(ActiveGenerationsContext);
  if (!ctx) {
    throw new Error(
      "useActiveGenerations must be used within ActiveGenerationsProvider"
    );
  }
  return ctx;
}
