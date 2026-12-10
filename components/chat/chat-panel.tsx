"use client";

import { useChat } from "@ai-sdk/react";
import type { FileUIPart, UIMessage } from "ai";
import { useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { useActiveGenerations } from "@/components/providers/active-generations-provider";
import { useConversations } from "@/hooks/use-conversations";
import { useModels } from "@/hooks/use-models";
import { useOllamaHealth } from "@/hooks/use-ollama-health";
import { useSettings } from "@/hooks/use-settings";
import { toUiMessagesAndMeta } from "@/lib/chat/hydrate";
import type { PreviewAttachment } from "@/lib/chat/attached-files";
import type { ApiResponse } from "@/types/api";
import type {
  SerializedConversation,
  SerializedMessage,
} from "@/types/chat";
import type { SerializedModel } from "@/types/ollama";
import { FilePreviewPanel } from "./file-preview-panel";
import type { MessageDisplayMeta } from "./message-bubble";
import { MessageInput } from "./message-input";
import { MessageList } from "./message-list";

interface ChatPanelProps {
  conversation?: SerializedConversation;
  initialMessages?: UIMessage[];
  initialMessageMeta?: Record<string, MessageDisplayMeta>;
  defaultModel: string | null;
  initialModels: SerializedModel[];
}

interface EditingTarget {
  messageId: string;
  parentId: string | null;
  index: number;
}

export function ChatPanel({
  conversation,
  initialMessages = [],
  initialMessageMeta = {},
  defaultModel,
  initialModels,
}: ChatPanelProps) {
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
    () => conversation?.model ?? defaultModel ?? initialModels[0]?.name ?? ""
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

  useEffect(() => {
    if (conversation || userPickedModelRef.current) return;
    const nextDefault =
      settings.defaultModel ?? availableModels[0]?.name ?? "";
    if (nextDefault && nextDefault !== selectedModel) {
      setSelectedModel(nextDefault);
    }
  }, [conversation, settings.defaultModel, availableModels, selectedModel]);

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

  async function handleRetryOrRegenerate(messageId?: string) {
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
          model: selectedModel,
          ...(selectedProvider ? { provider: selectedProvider } : {}),
          ...(supportsThinking ? { think: thinkEnabled } : {}),
        },
      });
    } catch {
      await mutateConversations();
    }
  }

  function handleEditPrompt(messageId: string, text: string, index: number) {
    const parentId = messageMetaById[messageId]?.parentId ?? null;
    setEditingTarget({ messageId, parentId, index });
    setInput(text);
  }

  async function handleSwitchBranch(targetMessageId: string) {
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
    } catch {
      toast.error("Failed to switch version");
    }
  }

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
  const [previewFile, setPreviewFile] = useState<PreviewAttachment | null>(
    null
  );

  useEffect(() => {
    setPreviewFile(null);
  }, [conversation?.id]);

  async function handleContinue(messageId: string) {
    if (!selectedModel || isCreatingConversation) return;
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
          model: selectedModel,
          ...(selectedProvider ? { provider: selectedProvider } : {}),
          ...(supportsThinking ? { think: thinkEnabled } : {}),
        },
      });
    } catch {
      await mutateConversations();
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-1 overflow-hidden">
      <div className="relative flex min-w-0 flex-1 flex-col">
        <MessageList
          messages={messages}
          status={effectiveStatus}
          isRecoveringStream={isRecoveringStream}
          chatError={error?.message}
          selectedModel={selectedModel}
          availableModels={availableModels}
          messageMetaById={messageMetaById}
          onSelectPrompt={(prompt) => setInput(prompt)}
          onQuoteSelection={handleQuoteSelection}
          onRetry={(id) => void handleRetryOrRegenerate(id)}
          onRegenerate={(id) => void handleRetryOrRegenerate(id)}
          onEditPrompt={handleEditPrompt}
          onSwitchBranch={(targetId) => void handleSwitchBranch(targetId)}
          onContinue={(id) => void handleContinue(id)}
          onOpenFilePreview={setPreviewFile}
        />

        <MessageInput
          input={input}
          onInputChange={setInput}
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
          onOpenFilePreview={setPreviewFile}
        />
      </div>

      {previewFile ? (
        <FilePreviewPanel
          file={previewFile}
          onClose={() => setPreviewFile(null)}
        />
      ) : null}
    </div>
  );
}
