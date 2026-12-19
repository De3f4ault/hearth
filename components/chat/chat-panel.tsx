"use client";

import { useChat } from "@ai-sdk/react";
import type { FileUIPart, UIMessage } from "ai";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { toast } from "sonner";
import useSWR from "swr";
import { useActiveGenerations } from "@/components/providers/active-generations-provider";
import { useConversations } from "@/hooks/use-conversations";
import { useModels } from "@/hooks/use-models";
import { useOllamaHealth } from "@/hooks/use-ollama-health";
import { useSettings } from "@/hooks/use-settings";
import { extractMessageParts } from "@/lib/ai/stream";
import { authFetch } from "@/lib/api-client";
import { toUiMessagesAndMeta } from "@/lib/chat/hydrate";
import type {
  AttachedImagePreview,
  PreviewAttachment,
} from "@/lib/chat/attached-files";
import {
  clearBranchPosition,
  clearDraft,
  clearScrollPosition,
  getLastUsedModel,
  getRecentModels,
  getSavedBranchPosition,
  recordUsedModel,
  saveBranchPosition,
} from "@/lib/chat/qol-storage";
import type { ApiResponse } from "@/types/api";
import type {
  SerializedChapter,
  SerializedConceptNode,
  SerializedConversation,
  SerializedMessage,
} from "@/types/chat";
import type { SerializedModel } from "@/types/ollama";
import type { SerializedWorkspace } from "@/lib/db/workspaces";
import { FilePreviewPanel } from "./file-preview-panel";
import { ImageLightbox } from "./image-lightbox";
import type { MessageDisplayMeta } from "./message-bubble";
import { MessageInput } from "./message-input";
import { MessageList } from "./message-list";

interface ChatPanelProps {
  conversation?: SerializedConversation;
  initialDraftText?: string | null;
  initialMessages?: UIMessage[];
  initialMessageMeta?: Record<string, MessageDisplayMeta>;
  defaultModel: string | null;
  initialModels: SerializedModel[];
  initialWorkspace?: SerializedWorkspace | null;
}

interface EditingTarget {
  messageId: string;
  parentId: string | null;
  index: number;
}

export function ChatPanel({
  conversation,
  initialDraftText,
  initialMessages = [],
  initialMessageMeta = {},
  defaultModel,
  initialModels,
  initialWorkspace = null,
}: ChatPanelProps) {
  const router = useRouter();
  const { mutateConversations } = useConversations();
  const { models: availableModels } = useModels(initialModels);
  const { isReachable, isChecking, recheck } = useOllamaHealth();
  const { settings } = useSettings();
  const {
    getOrCreateChat,
    promoteChat,
    setEntrySelectedModel,
    syncEntryMeta,
    stopStream,
  } = useActiveGenerations();

  const reactId = useId();
  const entryKeyRef = useRef<string>(conversation?.id ?? `draft-${reactId}`);
  const activeConvIdRef = useRef<string | undefined>(conversation?.id);

  const [input, setInput] = useState("");
  const [inputFocusRequest, setInputFocusRequest] = useState(0);
  const [quotedTexts, setQuotedTexts] = useState<string[]>([]);
  const [isCreatingConversation, setIsCreatingConversation] = useState(false);
  const [editingTarget, setEditingTarget] = useState<EditingTarget | null>(
    null
  );
  const [selectedModel, setSelectedModel] = useState<string>(
    () =>
      conversation?.model ??
      initialWorkspace?.defaultModel ??
      defaultModel ??
      initialModels[0]?.name ??
      ""
  );
  const userPickedModelRef = useRef(false);
  const [thinkEnabled, setThinkEnabled] = useState(true);
  const [convNumCtx, setConvNumCtx] = useState<number | undefined>(
    () => conversation?.parameters?.numCtx
  );

  const entry = getOrCreateChat({
    key: entryKeyRef.current,
    conversation,
    initialMessages,
    initialMessageMeta,
    selectedModel,
  });

  const [messageMetaById, setMessageMetaById] = useState<
    Record<string, MessageDisplayMeta>
  >(() => entry.messageMetaById);

  useEffect(() => {
    const sync = () => {
      setMessageMetaById({ ...entry.messageMetaById });
    };
    entry.listeners.add(sync);
    sync();
    return () => {
      entry.listeners.delete(sync);
    };
  }, [entry]);

  useEffect(() => {
    setThinkEnabled(true);
    setEditingTarget(null);
  }, [conversation?.id]);

  const [recentModels, setRecentModels] = useState<string[]>(() =>
    getRecentModels()
  );

  useEffect(() => {
    if (conversation || userPickedModelRef.current) return;
    const savedLast = getLastUsedModel();
    const validSaved =
      savedLast && availableModels.some((m) => m.name === savedLast)
        ? savedLast
        : null;
    const nextDefault =
      initialWorkspace?.defaultModel ??
      validSaved ??
      settings.defaultModel ??
      availableModels[0]?.name ??
      "";
    if (nextDefault && nextDefault !== selectedModel) {
      setSelectedModel(nextDefault);
    }
  }, [
    conversation,
    initialWorkspace?.defaultModel,
    settings.defaultModel,
    availableModels,
    selectedModel,
  ]);

  useEffect(() => {
    setEntrySelectedModel(entryKeyRef.current, selectedModel);
  }, [selectedModel, setEntrySelectedModel]);

  const selectedModelObj = availableModels.find(
    (m) => m.name === selectedModel
  );
  const selectedProvider = selectedModelObj?.provider;
  const supportsThinking = Boolean(
    selectedModelObj?.capabilities?.includes("thinking")
  );
  const supportsVision = Boolean(
    selectedModelObj?.capabilities?.includes("vision")
  );

  // Refs for volatile values so callbacks passed to memoized MessageList/MessageBubble stay stable.
  const selectedModelRef = useRef(selectedModel);
  selectedModelRef.current = selectedModel;
  const selectedProviderRef = useRef(selectedProvider);
  selectedProviderRef.current = selectedProvider;
  const supportsThinkingRef = useRef(supportsThinking);
  supportsThinkingRef.current = supportsThinking;
  const thinkEnabledRef = useRef(thinkEnabled);
  thinkEnabledRef.current = thinkEnabled;
  const availableModelsRef = useRef(availableModels);
  availableModelsRef.current = availableModels;
  const messageMetaByIdRef = useRef(messageMetaById);
  messageMetaByIdRef.current = messageMetaById;
  const isCreatingConversationRef = useRef(isCreatingConversation);
  isCreatingConversationRef.current = isCreatingConversation;

  const {
    messages,
    setMessages,
    sendMessage,
    regenerate,
    status,
    error,
  } = useChat({
    chat: entry.chat,
  });

  const chapterConvId = conversation?.id ?? activeConvIdRef.current;
  const shouldFetchChapters = Boolean(chapterConvId && messages.length > 10);
  const { data: chapters = [], mutate: mutateChapters } = useSWR<
    SerializedChapter[]
  >(
    shouldFetchChapters
      ? `/api/conversations/${chapterConvId}/chapters`
      : null,
    async (url: string) => {
      const res = await authFetch(url, { cache: "no-store" });
      if (!res.ok) return [];
      const body = (await res.json()) as ApiResponse<{
        chapters: SerializedChapter[];
      }>;
      return body.ok ? body.data.chapters : [];
    },
    { revalidateOnFocus: false }
  );

  const shouldFetchConcepts = Boolean(chapterConvId && messages.length >= 2);
  const { data: conceptNodes = [], mutate: mutateConcepts } = useSWR<
    SerializedConceptNode[]
  >(
    shouldFetchConcepts
      ? `/api/conversations/${chapterConvId}/concepts`
      : null,
    async (url: string) => {
      const res = await authFetch(url, { cache: "no-store" });
      if (!res.ok) return [];
      const body = (await res.json()) as ApiResponse<{
        nodes: SerializedConceptNode[];
      }>;
      return body.ok ? body.data.nodes : [];
    },
    { revalidateOnFocus: false }
  );

  // F5 recovery polling: if a conversation mounted with a STREAMING message
  // (after a full browser reload) and this Chat instance is not actively
  // streaming it via SSE, poll GET /api/conversations/[id] every 500ms.
  const lastMsgId = messages[messages.length - 1]?.id;
  const lastMsgIsDbStreaming =
    Boolean(lastMsgId && messageMetaById[lastMsgId]?.status === "STREAMING") &&
    status === "ready";
  const [isRecoveringStream, setIsRecoveringStream] = useState(
    lastMsgIsDbStreaming
  );
  const [suggestState, setSuggestState] = useState<{
    leadIn: string;
    suggestions: string[];
  }>({ leadIn: "", suggestions: [] });
  const composerTextareaRef = useRef<HTMLTextAreaElement>(null);
  const prevStatusRef = useRef(status);
  const suggestAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setIsRecoveringStream(lastMsgIsDbStreaming);
  }, [lastMsgIsDbStreaming]);

  useEffect(() => {
    const convId = activeConvIdRef.current;
    if (!convId || !isRecoveringStream) return;

    let cancelled = false;

    async function poll() {
      try {
        const res = await fetch(`/api/conversations/${convId}`, {
          cache: "no-store",
        });
        if (!res.ok || cancelled) return;
        const body = (await res.json()) as ApiResponse<{
          conversation: SerializedConversation;
          messages: SerializedMessage[];
        }>;
        if (!body.ok || cancelled) return;

        const { uiMessages, metaById } = toUiMessagesAndMeta(
          body.data.messages
        );
        setMessages(uiMessages);
        syncEntryMeta(entryKeyRef.current, metaById);

        const latest = body.data.messages[body.data.messages.length - 1];
        if (!latest || latest.status !== "STREAMING") {
          setIsRecoveringStream(false);
          await mutateConversations(
            (prev) =>
              prev?.map((c) =>
                c.id === convId ? { ...c, hasStreamingMessage: false } : c
              ),
            { revalidate: true }
          );
        }
      } catch {
        // Ignore transient poll errors; next tick will retry.
      }
    }

    const interval = setInterval(() => {
      void poll();
    }, 500);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [isRecoveringStream, mutateConversations, setMessages, syncEntryMeta]);

  async function handleSubmit(overrideText?: string, files?: FileUIPart[]) {
    const trimmed = (overrideText ?? input).trim();
    if ((!trimmed && (!files || files.length === 0)) || !selectedModel || isCreatingConversation) {
      return;
    }

    let convId = activeConvIdRef.current;

    if (!convId) {
      setIsCreatingConversation(true);
      try {
        const res = await fetch("/api/conversations", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: selectedModel,
            ...(initialWorkspace
              ? { workspaceId: initialWorkspace.id }
              : {}),
            ...(convNumCtx !== undefined
              ? { parameters: { numCtx: convNumCtx } }
              : {}),
          }),
        });
        const body = (await res.json()) as ApiResponse<{
          conversation: SerializedConversation;
        }>;

        if (!res.ok || !body.ok) {
          toast.error(
            !body.ok ? body.error.message : "Failed to create conversation"
          );
          return;
        }

        const created = body.data.conversation;
        convId = created.id;
        activeConvIdRef.current = created.id;

        promoteChat(entryKeyRef.current, created);
        entryKeyRef.current = created.id;

        await mutateConversations(
          (prev) => (prev ? [created, ...prev] : [created]),
          { revalidate: false }
        );
      } catch {
        toast.error("Failed to start conversation");
        return;
      } finally {
        setIsCreatingConversation(false);
      }
    }

    const activeEdit = editingTarget;
    let parentId: string | null =
      messages.length > 0 ? (messages[messages.length - 1]?.id ?? null) : null;

    if (activeEdit) {
      parentId = activeEdit.parentId;
      setMessages((prev) => prev.slice(0, activeEdit.index));
      setEditingTarget(null);
    }

    setInput("");
    clearDraft(convId);
    clearDraft(null);
    clearScrollPosition(convId);
    setSuggestState({ leadIn: "", suggestions: [] });
    recordUsedModel(selectedModel);
    setRecentModels(getRecentModels());
    await mutateConversations(
      (prev) =>
        prev?.map((c) =>
          c.id === convId ? { ...c, hasStreamingMessage: true } : c
        ),
      { revalidate: false }
    );

    try {
      await sendMessage(
        {
          text: trimmed,
          ...(files && files.length > 0 ? { files } : {}),
        },
        {
          body: {
            model: selectedModel,
            ...(selectedProvider ? { provider: selectedProvider } : {}),
            parentId,
            ...(supportsThinking ? { think: thinkEnabled } : {}),
          },
        }
      );
    } catch {
      await mutateConversations();
    }
  }

  function handleQuoteSelection(text: string) {
    const quote = text.trim();
    if (!quote) return;
    setQuotedTexts((current) => [...current, quote]);
    setInputFocusRequest((request) => request + 1);
  }

  const handleRetryOrRegenerate = useCallback(
    async (messageId?: string, modelOverride?: string) => {
      const targetModel = modelOverride ?? selectedModelRef.current;
      const targetModelObj = availableModelsRef.current.find(
        (m) => m.name === targetModel
      );
      const targetProvider = targetModelObj?.provider;
      const targetSupportsThinking = Boolean(
        targetModelObj?.capabilities?.includes("thinking")
      );

      const convId = activeConvIdRef.current;
      if (convId) {
        await mutateConversations(
          (prev) =>
            prev?.map((c) =>
              c.id === convId ? { ...c, hasStreamingMessage: true } : c
            ),
          { revalidate: false }
        );
      }

      try {
        await regenerate({
          ...(messageId ? { messageId } : {}),
          body: {
            model: targetModel,
            ...(targetProvider ? { provider: targetProvider } : {}),
            ...(targetSupportsThinking
              ? { think: thinkEnabledRef.current }
              : {}),
          },
        });
      } catch {
        await mutateConversations();
      }
    },
    [mutateConversations, regenerate]
  );

  const handleEditPrompt = useCallback(
    (messageId: string, text: string, index: number) => {
      const parentId = messageMetaByIdRef.current[messageId]?.parentId ?? null;
      setEditingTarget({ messageId, parentId, index });
      setInput(text);
    },
    []
  );

  const handleSwitchBranch = useCallback(
    async (targetMessageId: string) => {
      const convId = activeConvIdRef.current;
      if (!convId) return;

      try {
        const res = await fetch(`/api/conversations/${convId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ activeLeafId: targetMessageId }),
        });
        const body = (await res.json()) as ApiResponse<{
          conversation: SerializedConversation;
          messages?: SerializedMessage[];
        }>;
        if (!res.ok || !body.ok || !body.data.messages) {
          toast.error("Failed to switch version");
          return;
        }

        const { uiMessages, metaById } = toUiMessagesAndMeta(body.data.messages);
        setMessages(uiMessages);
        syncEntryMeta(entryKeyRef.current, metaById);
        saveBranchPosition(convId, targetMessageId);
        void mutateChapters();
        void mutateConcepts();
      } catch {
        toast.error("Failed to switch version");
      }
    },
    [mutateChapters, mutateConcepts, setMessages, syncEntryMeta]
  );

  async function handleUpdateConversationNumCtx(nextNumCtx: number) {
    const prevNumCtx = convNumCtx;
    setConvNumCtx(nextNumCtx);
    const convId = activeConvIdRef.current;
    if (!convId) {
      toast.success(
        `Context set to ${nextNumCtx.toLocaleString()} for this conversation.`
      );
      return;
    }

    try {
      const mergedParams = {
        ...(conversation?.parameters ?? {}),
        numCtx: nextNumCtx,
      };
      const res = await fetch(`/api/conversations/${convId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ parameters: mergedParams }),
      });
      const body = (await res.json()) as ApiResponse<{
        conversation: SerializedConversation;
      }>;
      if (!res.ok || !body.ok) {
        setConvNumCtx(prevNumCtx);
        toast.error(
          !body.ok ? body.error.message : "Failed to update context length"
        );
        return;
      }

      await mutateConversations(
        (prev) =>
          prev?.map((c) => (c.id === convId ? body.data.conversation : c)),
        { revalidate: false }
      );
      toast.success(
        `Context set to ${nextNumCtx.toLocaleString()} for this conversation.`
      );
    } catch {
      setConvNumCtx(prevNumCtx);
      toast.error("Failed to update context length");
    }
  }

  const effectiveStatus = isRecoveringStream ? "streaming" : status;
  const effectiveNumCtx = convNumCtx ?? settings.defaultNumCtx;
  // Restore saved branch position on conversation load if it differs from DB activeLeafId.
  const restoredBranchConvRef = useRef<string | null>(null);
  useEffect(() => {
    const convId = conversation?.id;
    if (!convId || restoredBranchConvRef.current === convId) return;
    restoredBranchConvRef.current = convId;

    if (effectiveStatus === "streaming" || effectiveStatus === "submitted") {
      return;
    }

    const savedLeaf = getSavedBranchPosition(convId);
    if (!savedLeaf || savedLeaf === conversation.activeLeafId) return;

    let cancelled = false;
    fetch(`/api/conversations/${convId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ activeLeafId: savedLeaf }),
    })
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          clearBranchPosition(convId);
          return;
        }
        const body = (await res.json()) as ApiResponse<{
          conversation: SerializedConversation;
          messages?: SerializedMessage[];
        }>;
        if (!body.ok || !body.data.messages || cancelled) return;
        const { uiMessages, metaById } = toUiMessagesAndMeta(body.data.messages);
        setMessages(uiMessages);
        syncEntryMeta(entryKeyRef.current, metaById);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [
    conversation?.id,
    conversation?.activeLeafId,
    effectiveStatus,
    setMessages,
    syncEntryMeta,
  ]);

  // Esc shortcut: stop active generation.
  useEffect(() => {
    function handleGlobalStop() {
      if (
        effectiveStatus === "submitted" ||
        effectiveStatus === "streaming" ||
        isRecoveringStream
      ) {
        void stopStream(entryKeyRef.current, "Cancelled by user");
      }
    }
    window.addEventListener("hearth:stop-generation", handleGlobalStop);
    return () =>
      window.removeEventListener("hearth:stop-generation", handleGlobalStop);
  }, [effectiveStatus, isRecoveringStream, stopStream]);

  const regenerateModels = useMemo(
    () =>
      [
        ...recentModels.filter(
          (name) =>
            name !== selectedModel &&
            availableModels.some((m) => m.name === name)
        ),
        ...availableModels
          .map((m) => m.name)
          .filter(
            (name) => name !== selectedModel && !recentModels.includes(name)
          ),
      ].slice(0, 3),
    [recentModels, selectedModel, availableModels]
  );
  const [previewFile, setPreviewFile] = useState<PreviewAttachment | null>(
    null
  );
  const [lightboxState, setLightboxState] = useState<{
    images: AttachedImagePreview[];
    index: number;
  } | null>(null);

  useEffect(() => {
    setPreviewFile(null);
    setLightboxState(null);
  }, [conversation?.id]);

  const handleOpenFilePreview = useCallback((file: PreviewAttachment) => {
    setPreviewFile(file);
  }, []);

  const handleClosePreviewFile = useCallback(() => {
    setPreviewFile(null);
  }, []);

  const handleOpenImageLightbox = useCallback(
    (images: AttachedImagePreview[], index: number) => {
      setLightboxState({ images, index });
    },
    []
  );

  const handleCloseImageLightbox = useCallback(() => {
    setLightboxState(null);
  }, []);

  const handleContinue = useCallback(
    async (messageId: string) => {
      if (!selectedModelRef.current || isCreatingConversationRef.current) return;
      const convId = activeConvIdRef.current;
      if (!convId) return;

      await mutateConversations(
        (prev) =>
          prev?.map((c) =>
            c.id === convId ? { ...c, hasStreamingMessage: true } : c
          ),
        { revalidate: false }
      );

      try {
        await regenerate({
          messageId,
          body: {
            continueMessageId: messageId,
            model: selectedModelRef.current,
            ...(selectedProviderRef.current
              ? { provider: selectedProviderRef.current }
              : {}),
            ...(supportsThinkingRef.current
              ? { think: thinkEnabledRef.current }
              : {}),
          },
        });
      } catch {
        await mutateConversations();
      }
    },
    [mutateConversations, regenerate]
  );

  const handleFork = useCallback(
    async (messageId: string) => {
      const convId = activeConvIdRef.current;
      if (!convId) return;

      try {
        const res = await fetch(`/api/conversations/${convId}/fork`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId }),
        });
        const body = (await res.json()) as ApiResponse<{
          conversation: SerializedConversation;
        }>;
        if (!res.ok || !body.ok) {
          toast.error(!body.ok ? body.error.message : "Failed to fork conversation");
          return;
        }

        await mutateConversations(
          (prev) => [body.data.conversation, ...(prev ?? [])],
          { revalidate: false }
        );
        toast.success("Forked conversation");
        router.push(`/chat/${body.data.conversation.id}`);
      } catch {
        toast.error("Failed to fork conversation");
      }
    },
    [mutateConversations, router]
  );

  useEffect(() => {
    setSuggestState({ leadIn: "", suggestions: [] });
    suggestAbortRef.current?.abort();
    suggestAbortRef.current = null;
  }, [conversation?.id]);

  const prevChapterStatusRef = useRef(status);
  useEffect(() => {
    const prev = prevChapterStatusRef.current;
    prevChapterStatusRef.current = status;
    const justFinished =
      (prev === "streaming" || prev === "submitted") && status === "ready";
    if (!justFinished || !chapterConvId) return;

    const timer = setTimeout(() => {
      if (messages.length > 10) {
        void mutateChapters();
      }
      if (messages.length >= 2) {
        void mutateConcepts();
      }
    }, 1500);
    return () => clearTimeout(timer);
  }, [status, chapterConvId, messages.length, mutateChapters, mutateConcepts]);

  useEffect(() => {
    const prev = prevStatusRef.current;
    prevStatusRef.current = status;

    if (status === "submitted" || status === "streaming") {
      setSuggestState({ leadIn: "", suggestions: [] });
      suggestAbortRef.current?.abort();
      suggestAbortRef.current = null;
      return;
    }

    const justFinished =
      (prev === "streaming" || prev === "submitted") && status === "ready";
    if (!justFinished || !settings.showSuggestions) return;

    const lastMsg = messages[messages.length - 1];
    if (!lastMsg || lastMsg.role !== "assistant") return;
    if (messageMetaById[lastMsg.id]?.status === "ABORTED") return;

    const { text: lastText } = extractMessageParts(lastMsg.parts);
    const trimmedLast = lastText.trim();
    const wordCount = trimmedLast ? trimmedLast.split(/\s+/).length : 0;
    if (wordCount < 200) return;

    const recentPayload = messages
      .slice(-3)
      .filter((m): m is UIMessage & { role: "user" | "assistant" } =>
        m.role === "user" || m.role === "assistant"
      )
      .map((m) => ({
        role: m.role,
        content: extractMessageParts(m.parts).text,
      }))
      .filter((m) => m.content.trim().length > 0);

    if (recentPayload.length === 0) return;

    suggestAbortRef.current?.abort();
    const controller = new AbortController();
    suggestAbortRef.current = controller;

    void fetch("/api/chat/suggest", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: recentPayload,
        model: selectedModel || undefined,
      }),
      signal: controller.signal,
    })
      .then(async (res) => {
        if (!res.ok) return;
        const body = (await res.json()) as ApiResponse<{
          leadIn: string;
          suggestions: string[];
        }>;
        if (controller.signal.aborted || !body.ok) return;
        setSuggestState({
          leadIn: body.data.leadIn ?? "",
          suggestions: body.data.suggestions ?? [],
        });
      })
      .catch(() => {
        // Ignore abort or background suggestion errors.
      });
  }, [
    status,
    messages,
    messageMetaById,
    settings.showSuggestions,
    selectedModel,
  ]);

  useEffect(() => {
    return () => {
      suggestAbortRef.current?.abort();
    };
  }, []);

  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => {
      const el = composerTextareaRef.current;
      if (!el) return;
      el.focus();
      const len = el.value.length;
      el.setSelectionRange(len, len);
    });
  }, []);

  const handleSelectSuggestion = useCallback(
    (prompt: string) => {
      setInput(prompt);
      setSuggestState({ leadIn: "", suggestions: [] });
      focusComposer();
    },
    [focusComposer]
  );

  const handleSelectPrompt = useCallback(
    (prompt: string) => {
      setInput(prompt);
      focusComposer();
    },
    [focusComposer]
  );

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      <div className="relative flex min-w-0 flex-1 flex-col">
        <MessageList
          conversationId={conversation?.id ?? null}
          messages={messages}
          status={effectiveStatus}
          isRecoveringStream={isRecoveringStream}
          chatError={error?.message}
          selectedModel={selectedModel}
          availableModels={availableModels}
          messageMetaById={messageMetaById}
          chapters={chapters}
          conceptNodes={conceptNodes}
          onConceptMoved={() => {
            void mutateConcepts();
          }}
          suggestionLeadIn={
            settings.showSuggestions ? suggestState.leadIn : ""
          }
          suggestions={settings.showSuggestions ? suggestState.suggestions : []}
          onSelectPrompt={handleSelectPrompt}
          onSelectSuggestion={handleSelectSuggestion}
          onQuoteSelection={handleQuoteSelection}
          onRetry={handleRetryOrRegenerate}
          onRegenerate={handleRetryOrRegenerate}
          regenerateModels={regenerateModels}
          onEditPrompt={handleEditPrompt}
          onSwitchBranch={handleSwitchBranch}
          onContinue={handleContinue}
          onFork={handleFork}
          onOpenFilePreview={handleOpenFilePreview}
          onOpenImageLightbox={handleOpenImageLightbox}
        />

        <MessageInput
          conversationId={conversation?.id ?? null}
          initialDraftText={initialDraftText ?? conversation?.draftText ?? null}
          input={input}
          onInputChange={setInput}
          textareaRef={composerTextareaRef}
          focusRequest={inputFocusRequest}
          quotedTexts={quotedTexts}
          onRemoveQuote={(index) =>
            setQuotedTexts((current) =>
              current.filter((_, quoteIndex) => quoteIndex !== index)
            )
          }
          onClearQuotes={() => setQuotedTexts([])}
          onSubmit={(composedText, files) => void handleSubmit(composedText, files)}
          onStop={() => void stopStream(entryKeyRef.current, "Cancelled by user")}
          status={effectiveStatus}
          selectedModel={selectedModel}
          onModelChange={(next) => {
            userPickedModelRef.current = true;
            setSelectedModel(next);
          }}
          availableModels={availableModels}
          selectedProvider={selectedProvider}
          supportsThinking={supportsThinking}
          supportsVision={supportsVision}
          effectiveNumCtx={effectiveNumCtx}
          onUpdateNumCtx={(nextCtx) =>
            void handleUpdateConversationNumCtx(nextCtx)
          }
          thinkEnabled={thinkEnabled}
          onThinkChange={setThinkEnabled}
          isOllamaReachable={
            selectedProvider && selectedProvider !== "ollama" ? true : isReachable
          }
          isCheckingHealth={isChecking}
          onRecheckHealth={() => void recheck()}
          isCreatingConversation={isCreatingConversation}
          isRecoveringStream={isRecoveringStream}
          isEditingPrompt={Boolean(editingTarget)}
          onCancelEdit={() => {
            setEditingTarget(null);
            setInput("");
          }}
          onOpenFilePreview={handleOpenFilePreview}
          onOpenImageLightbox={handleOpenImageLightbox}
        />
      </div>

      {previewFile ? (
        <FilePreviewPanel
          file={previewFile}
          onClose={handleClosePreviewFile}
        />
      ) : null}

      {lightboxState ? (
        <ImageLightbox
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          onClose={handleCloseImageLightbox}
        />
      ) : null}
    </div>
  );
}
