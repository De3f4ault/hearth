"use client";

import type { ChatStatus, FileUIPart } from "ai";
import {
  AlertTriangle,
  ArrowUp,
  Brain,
  FileText,
  Plus,
  RefreshCw,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  useLayoutEffect,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ScrollArea, ScrollBar } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type {
  AttachedImagePreview,
  PreviewAttachment,
} from "@/lib/chat/attached-files";
import { clearDraft, getDraft, setDraft } from "@/lib/chat/qol-storage";
import { cn } from "@/lib/utils";
import type { ApiResponse } from "@/types/api";
import type { SerializedConversation } from "@/types/chat";
import type { SerializedModel } from "@/types/ollama";
import { ModelSelector } from "./model-selector";
import { StopButton } from "./stop-button";

interface PastedChunk {
  id: string;
  content: string;
  previewTitle: string;
}

interface AttachedImage {
  id: string;
  filename: string;
  mediaType: string;
  url: string;
}

interface AttachedTextFile {
  id: string;
  filename: string;
  extension: string;
  sizeBytes: number;
  content: string;
}

const PASTE_CHAR_THRESHOLD = 400;
const PASTE_LINE_THRESHOLD = 8;
const MAX_TEXT_FILE_BYTES = 512 * 1024;

const TEXT_FILE_EXTENSIONS = new Set([
  "txt",
  "md",
  "json",
  "csv",
  "py",
  "js",
  "jsx",
  "ts",
  "tsx",
  "html",
  "css",
  "sql",
  "yaml",
  "yml",
  "xml",
  "sh",
  "log",
  "toml",
  "ini",
  "cfg",
  "conf",
  "rst",
  "r",
  "lua",
  "pl",
  "rb",
  "php",
  "java",
  "go",
  "rs",
  "kt",
  "swift",
  "c",
  "cpp",
  "h",
  "hpp",
  "m",
  "scala",
  "graphql",
  "proto",
]);

const SPECIAL_FILENAMES = new Set([
  "dockerfile",
  "makefile",
  "rakefile",
  "gemfile",
  "procfile",
  ".gitignore",
  ".gitattributes",
  ".env",
  ".env.example",
  ".dockerignore",
  ".npmignore",
  "license",
  "readme",
  "changelog",
]);

const EXT_TO_LANG: Record<string, string> = {
  py: "python",
  js: "javascript",
  jsx: "jsx",
  ts: "typescript",
  tsx: "tsx",
  md: "markdown",
  sh: "bash",
  yml: "yaml",
  toml: "toml",
  ini: "ini",
  cfg: "ini",
  conf: "ini",
  rst: "rest",
  r: "r",
  lua: "lua",
  pl: "perl",
  rb: "ruby",
  php: "php",
  java: "java",
  go: "go",
  rs: "rust",
  kt: "kotlin",
  swift: "swift",
  c: "c",
  cpp: "cpp",
  h: "c",
  hpp: "cpp",
  m: "objectivec",
  scala: "scala",
  graphql: "graphql",
  proto: "protobuf",
};

function getExtension(filename: string): string {
  const parts = filename.toLowerCase().split(".");
  return parts.length > 1 ? parts[parts.length - 1] : "";
}

const IMAGE_FILE_EXTENSIONS = new Set([
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "bmp",
  "svg",
  "avif",
  "heic",
  "heif",
]);

const EXT_TO_IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  bmp: "image/bmp",
  svg: "image/svg+xml",
  avif: "image/avif",
  heic: "image/heic",
  heif: "image/heif",
};

function isImageFile(file: File): boolean {
  if (file.type.startsWith("image/")) return true;
  return IMAGE_FILE_EXTENSIONS.has(getExtension(file.name));
}

function resolveImageMediaType(file: File): string {
  if (file.type.startsWith("image/")) return file.type;
  return EXT_TO_IMAGE_MIME[getExtension(file.name)] ?? "image/png";
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error(`Failed to read "${file.name}"`));
    };
    reader.onerror = () => reject(reader.error ?? new Error(`Failed to read "${file.name}"`));
    reader.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") resolve(reader.result);
      else reject(new Error(`Failed to read "${file.name}"`));
    };
    reader.onerror = () => reject(reader.error ?? new Error(`Failed to read "${file.name}"`));
    reader.readAsText(file);
  });
}

function isSupportedTextFile(file: File): boolean {
  if (file.type.startsWith("text/") || file.type === "application/json") {
    return true;
  }
  const lowerName = file.name.toLowerCase();
  if (SPECIAL_FILENAMES.has(lowerName)) return true;
  return TEXT_FILE_EXTENSIONS.has(getExtension(file.name));
}

function formatAttachedFileBlock(file: AttachedTextFile): string {
  const lang = EXT_TO_LANG[file.extension] ?? file.extension;
  const fence = file.content.includes("```") ? "````" : "```";
  return `[File: ${file.filename}]\n${fence}${lang}\n${file.content.trimEnd()}\n${fence}`;
}

function formatMarkdownQuote(text: string): string {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");
}

function formatBytesLabel(chars: number): string {
  const kb = chars / 1024;
  return kb >= 1 ? `${kb.toFixed(1)} KB` : `${chars} B`;
}

interface MessageInputProps {
  conversationId?: string | null;
  initialDraftText?: string | null;
  input: string;
  onInputChange: (value: string) => void;
  focusRequest?: number;
  quotedTexts: string[];
  onRemoveQuote: (index: number) => void;
  onClearQuotes: () => void;
  onSubmit: (composedText?: string, files?: FileUIPart[]) => void;
  onStop: () => void;
  status: ChatStatus;
  selectedModel: string;
  onModelChange: (modelName: string) => void;
  availableModels: SerializedModel[];
  selectedProvider?: string;
  supportsThinking: boolean;
  supportsVision?: boolean;
  effectiveNumCtx?: number;
  onUpdateNumCtx?: (numCtx: number) => void;
  thinkEnabled: boolean;
  onThinkChange: (enabled: boolean) => void;
  isOllamaReachable: boolean;
  isCheckingHealth: boolean;
  onRecheckHealth: () => void;
  isCreatingConversation: boolean;
  isRecoveringStream?: boolean;
  isEditingPrompt?: boolean;
  onCancelEdit?: () => void;
  onOpenFilePreview?: (file: PreviewAttachment) => void;
  onOpenImageLightbox?: (images: AttachedImagePreview[], index: number) => void;
  textareaRef?: React.RefObject<HTMLTextAreaElement | null>;
}

export function MessageInput({
  conversationId,
  initialDraftText,
  input,
  onInputChange,
  focusRequest = 0,
  quotedTexts,
  onRemoveQuote,
  onClearQuotes,
  onSubmit,
  onStop,
  status,
  selectedModel,
  onModelChange,
  availableModels,
  selectedProvider,
  supportsThinking,
  supportsVision = false,
  effectiveNumCtx = 4096,
  onUpdateNumCtx,
  thinkEnabled,
  onThinkChange,
  isOllamaReachable,
  isCheckingHealth,
  onRecheckHealth,
  isCreatingConversation,
  isRecoveringStream = false,
  isEditingPrompt = false,
  onCancelEdit,
  onOpenFilePreview,
  onOpenImageLightbox,
  textareaRef: externalTextareaRef,
}: MessageInputProps) {
  const [pastedChunks, setPastedChunks] = useState<PastedChunk[]>([]);
  const [previewChunk, setPreviewChunk] = useState<PastedChunk | null>(null);
  const [attachedImages, setAttachedImages] = useState<AttachedImage[]>([]);
  const [attachedFiles, setAttachedFiles] = useState<AttachedTextFile[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [dismissedCtxSignature, setDismissedCtxSignature] = useState<
    string | null
  >(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const internalTextareaRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = externalTextareaRef ?? internalTextareaRef;

  function autoResizeTextarea(el: HTMLTextAreaElement) {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 192)}px`;
    el.style.overflowY = el.scrollHeight > 192 ? "auto" : "hidden";
  }

  useLayoutEffect(() => {
    if (textareaRef.current) {
      autoResizeTextarea(textareaRef.current);
    }
  }, [input, textareaRef]);

  // Track live input and recent typing for visibilitychange & unmount flush.
  const inputRef = useRef(input);
  inputRef.current = input;
  const isTypingRecentlyRef = useRef(false);
  const typingCooldownRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSyncedServerDraftRef = useRef<string>(initialDraftText ?? "");
  const serverPatchDirtyRef = useRef(false);

  // Restore draft on mount / conversation change with 3-case conflict handling.
  const restoredForRef = useRef<string | null>(null);
  useEffect(() => {
    const key = conversationId ?? "new";
    if (restoredForRef.current === key || isEditingPrompt) return;
    restoredForRef.current = key;

    const localDraft = getDraft(conversationId);
    const serverDraft = initialDraftText ?? "";
    lastSyncedServerDraftRef.current = serverDraft;

    if (localDraft && serverDraft && localDraft !== serverDraft) {
      // Case 3: Both non-empty & differ — prefer local, offer one-click restore.
      if (!inputRef.current) {
        onInputChange(localDraft);
      }
      toast("Server draft and local draft differ.", {
        duration: 10_000,
        action: {
          label: "Restore server version",
          onClick: () => {
            onInputChange(serverDraft);
            setDraft(conversationId, serverDraft);
            lastSyncedServerDraftRef.current = serverDraft;
            serverPatchDirtyRef.current = false;
          },
        },
      });
      return;
    }

    if (serverDraft && !localDraft) {
      // Case 1: Only server draft exists.
      if (!inputRef.current) {
        onInputChange(serverDraft);
      }
      setDraft(conversationId, serverDraft);
      return;
    }

    if (localDraft && !inputRef.current) {
      // Case 2: Only local draft exists.
      onInputChange(localDraft);
      if (conversationId && localDraft !== serverDraft) {
        serverPatchDirtyRef.current = true;
      }
    }
  }, [conversationId, initialDraftText, isEditingPrompt, onInputChange]);

  // Debounced localStorage draft persistence (500ms).
  useEffect(() => {
    if (isEditingPrompt) return;
    const timer = setTimeout(() => {
      setDraft(conversationId, input);
    }, 500);
    return () => clearTimeout(timer);
  }, [conversationId, input, isEditingPrompt]);

  // Debounced server-backed draft persistence (800ms) + unmount flush.
  useEffect(() => {
    if (!conversationId || isEditingPrompt) return;

    const normalized = input.trim().length > 0 ? input : "";
    if (normalized === lastSyncedServerDraftRef.current) {
      serverPatchDirtyRef.current = false;
      return;
    }

    serverPatchDirtyRef.current = true;
    const timer = setTimeout(() => {
      const payload = input.trim().length > 0 ? input : null;
      serverPatchDirtyRef.current = false;
      lastSyncedServerDraftRef.current = payload ?? "";
      fetch(`/api/conversations/${conversationId}/draft`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftText: payload }),
      }).catch(() => {});
    }, 800);

    return () => clearTimeout(timer);
  }, [conversationId, input, isEditingPrompt]);

  useEffect(() => {
    if (!conversationId) return;
    return () => {
      if (!serverPatchDirtyRef.current || isEditingPrompt) return;
      const val = inputRef.current;
      const payload = val.trim().length > 0 ? val : null;
      serverPatchDirtyRef.current = false;
      fetch(`/api/conversations/${conversationId}/draft`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draftText: payload }),
        keepalive: true,
      }).catch(() => {});
    };
  }, [conversationId, isEditingPrompt]);

  // Sync latest server draft when tab regains focus (only if composer is empty & idle).
  useEffect(() => {
    if (!conversationId) return;

    async function handleVisibilityChange() {
      if (document.visibilityState !== "visible") return;
      if (isEditingPrompt || isTypingRecentlyRef.current) return;

      const res = await fetch(`/api/conversations/${conversationId}`, {
        cache: "no-store",
      }).catch(() => null);
      if (!res?.ok) return;

      const body = (await res.json()) as ApiResponse<{
        conversation: SerializedConversation;
      }>;
      if (!body.ok) return;

      const serverDraft = body.data.conversation.draftText ?? "";
      lastSyncedServerDraftRef.current = serverDraft;
      if (!inputRef.current.trim() && serverDraft) {
        onInputChange(serverDraft);
        setDraft(conversationId, serverDraft);
      }
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [conversationId, isEditingPrompt, onInputChange]);

  useEffect(() => {
    if (focusRequest === 0) return;
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.focus();
    textarea.setSelectionRange(textarea.value.length, textarea.value.length);
  }, [focusRequest, textareaRef]);

  const isGenerating =
    status === "submitted" || status === "streaming" || isRecoveringStream;
  const hasModel = selectedModel.trim().length > 0;
  const hasUnsupportedImages = attachedImages.length > 0 && !supportsVision;
  const hasContent =
    input.trim().length > 0 ||
    quotedTexts.length > 0 ||
    pastedChunks.length > 0 ||
    attachedImages.length > 0 ||
    attachedFiles.length > 0;
  const canSend =
    hasContent &&
    hasModel &&
    !isGenerating &&
    !isCreatingConversation &&
    !hasUnsupportedImages;

  const isOllamaProvider = (selectedProvider ?? "ollama") === "ollama";
  const draftCharCount =
    input.trim().length +
    quotedTexts.reduce((sum, quote) => sum + quote.length + 4, 0) +
    attachedFiles.reduce((sum, f) => sum + f.content.length + 24, 0) +
    pastedChunks.reduce((sum, c) => sum + c.content.length + 24, 0);
  const estimatedTokens = Math.ceil(draftCharCount / 4);
  const ctxSignature = `${selectedModel}|${attachedFiles.length}|${pastedChunks.length}|${quotedTexts.length}`;
  const showOllamaContextBanner =
    isOllamaProvider &&
    hasModel &&
    draftCharCount > 0 &&
    estimatedTokens > effectiveNumCtx * 0.8 &&
    dismissedCtxSignature !== ctxSignature;

  function processImageFiles(files: File[]) {
    const imageFiles = files.filter(isImageFile);
    if (imageFiles.length === 0) return;

    if (!supportsVision) {
      toast.error(
        `Model ${selectedModel || "selected"} does not support images.`
      );
      return;
    }

    void Promise.allSettled(
      imageFiles.map(async (file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        filename: file.name || "image.png",
        mediaType: resolveImageMediaType(file),
        url: await readFileAsDataUrl(file),
      }))
    ).then((results) => {
      const loaded: AttachedImage[] = [];
      results.forEach((result, idx) => {
        if (result.status === "fulfilled") {
          loaded.push(result.value);
        } else {
          toast.error(`Failed to read "${imageFiles[idx]?.name ?? "image"}".`);
        }
      });
      if (loaded.length > 0) {
        setAttachedImages((prev) => [...prev, ...loaded]);
      }
    });
  }

  function processTextFiles(files: File[]) {
    const candidates = files.filter((file) => !isImageFile(file));
    const accepted: File[] = [];
    for (const file of candidates) {
      if (!isSupportedTextFile(file)) {
        toast.error(`Unsupported file type: ${file.name}`);
        continue;
      }
      if (file.size > MAX_TEXT_FILE_BYTES) {
        toast.error(`"${file.name}" exceeds the 512 KB text upload limit.`);
        continue;
      }
      accepted.push(file);
    }
    if (accepted.length === 0) return;

    void Promise.allSettled(
      accepted.map(async (file) => {
        const content = await readFileAsText(file);
        if (content.includes("\u0000")) {
          throw new Error(`"${file.name}" appears to be a binary file.`);
        }
        return {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          filename: file.name,
          extension: getExtension(file.name),
          sizeBytes: file.size,
          content,
        };
      })
    ).then((results) => {
      const loaded: AttachedTextFile[] = [];
      results.forEach((result, idx) => {
        if (result.status === "fulfilled") {
          loaded.push(result.value);
        } else {
          const msg =
            result.reason instanceof Error
              ? result.reason.message
              : `Failed to read "${accepted[idx]?.name ?? "file"}".`;
          toast.error(msg);
        }
      });
      if (loaded.length > 0) {
        setAttachedFiles((prev) => [...prev, ...loaded]);
      }
    });
  }

  function submitComposed() {
    if (!canSend) return;
    const imageParts: FileUIPart[] | undefined =
      attachedImages.length > 0
        ? attachedImages.map((img) => ({
            type: "file",
            mediaType: img.mediaType,
            filename: img.filename,
            url: img.url,
          }))
        : undefined;

    const fileBlocks = attachedFiles.map(formatAttachedFileBlock);
    const pastedBlocks = pastedChunks
      .filter((c) => c.content.trim().length > 0)
      .map((c) => {
        const fence = c.content.includes("```") ? "````" : "```";
        return `[Pasted: ${c.previewTitle}]\n${fence}text\n${c.content.trimEnd()}\n${fence}`;
      });
    const quoteBlocks = quotedTexts.map(formatMarkdownQuote);
    const sections = [...fileBlocks, ...pastedBlocks, ...quoteBlocks];

    let composed: string | undefined;
    if (sections.length > 0) {
      if (input.trim()) sections.push(input.trim());
      composed = sections.join("\n\n");
    }

    const textForEstimate = composed ?? input.trim();
    if (!isOllamaProvider && textForEstimate.length > 0) {
      const sendTokens = Math.ceil(textForEstimate.length / 4);
      if (sendTokens > 200_000) {
        const approxK = Math.round(sendTokens / 1000);
        toast.warning(
          `This content is ~${approxK}k tokens. Cloud providers charge per token — this may be expensive.`
        );
      }
    }

    setAttachedFiles([]);
    setPastedChunks([]);
    setAttachedImages([]);
    onClearQuotes();
    setDismissedCtxSignature(null);
    onSubmit(composed, imageParts);
  }

  function handleFormSubmit(e: FormEvent) {
    e.preventDefault();
    submitComposed();
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const pastedFiles = Array.from(e.clipboardData.files ?? []).filter((f) =>
      f.type.startsWith("image/")
    );
    if (pastedFiles.length > 0) {
      e.preventDefault();
      processImageFiles(pastedFiles);
      return;
    }

    const pasted = e.clipboardData.getData("text");
    if (!pasted) return;
    const lineCount = pasted.split("\n").length;
    if (
      pasted.length <= PASTE_CHAR_THRESHOLD &&
      lineCount <= PASTE_LINE_THRESHOLD
    ) {
      return;
    }
    e.preventDefault();
    const firstLine = pasted
      .split("\n")
      .map((l) => l.trim())
      .find(Boolean);
    const previewTitle = firstLine
      ? firstLine.slice(0, 32)
      : "Pasted text";
    setPastedChunks((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        content: pasted,
        previewTitle,
      },
    ]);
  }

  function handleInlinePaste(chunk: PastedChunk) {
    setPastedChunks((prev) => prev.filter((c) => c.id !== chunk.id));
    onInputChange(input ? `${input}\n${chunk.content}` : chunk.content);
    setPreviewChunk(null);
  }

  function handleDragOver(e: DragEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  }

  function handleDragLeave(e: DragEvent<HTMLFormElement>) {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  }

  function handleDrop(e: DragEvent<HTMLFormElement>) {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.length) {
      const selectedFiles = Array.from(e.dataTransfer.files);
      processImageFiles(selectedFiles);
      processTextFiles(selectedFiles);
    }
  }

  function handleAttachmentInputChange(e: ChangeEvent<HTMLInputElement>) {
    if (e.target.files?.length) {
      const selectedFiles = Array.from(e.target.files);
      e.target.value = "";
      processImageFiles(selectedFiles);
      processTextFiles(selectedFiles);
      return;
    }
    e.target.value = "";
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Escape" && isEditingPrompt && onCancelEdit) {
      e.preventDefault();
      onCancelEdit();
      return;
    }
    if (e.key !== "Enter" || e.nativeEvent.isComposing) {
      return;
    }
    if (e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const el = e.currentTarget;
      const start = el.selectionStart ?? input.length;
      const end = el.selectionEnd ?? input.length;
      const nextValue = `${input.slice(0, start)}\n${input.slice(end)}`;
      onInputChange(nextValue);
      requestAnimationFrame(() => {
        const target = textareaRef.current;
        if (!target) return;
        const caret = start + 1;
        target.selectionStart = caret;
        target.selectionEnd = caret;
        autoResizeTextarea(target);
      });
      return;
    }
    const isCoarsePointer =
      typeof window !== "undefined" &&
      window.matchMedia("(pointer: coarse)").matches;
    if (isCoarsePointer) {
      return;
    }
    if (!e.shiftKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      clearDraft(conversationId);
      clearDraft(null);
      submitComposed();
    }
  }

  return (
    <>
      <div className="relative z-10 w-full shrink-0 bg-gradient-to-t from-background via-background/90 to-transparent px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:pb-4">
        <div className="pointer-events-auto mx-auto w-full max-w-4xl space-y-2 md:pr-16">
          {!isCheckingHealth && !isOllamaReachable ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-800 dark:text-amber-300">
              <span className="flex items-center gap-2">
                <AlertTriangle className="size-3.5 shrink-0" />
                <span>
                  Ollama appears offline. Check{" "}
                  <Link
                    href="/settings"
                    className="underline underline-offset-2"
                  >
                    Settings
                  </Link>{" "}
                  or start your local Ollama daemon.
                </span>
              </span>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={onRecheckHealth}
                className="gap-1 text-xs"
              >
                <RefreshCw className="size-3" />
                Retry
              </Button>
            </div>
          ) : null}

          <form
            onSubmit={handleFormSubmit}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className={cn(
              "space-y-2 rounded-2xl transition-colors",
              isDragging && "ring-2 ring-sky-500/30"
            )}
          >
            <input
              ref={attachmentInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={handleAttachmentInputChange}
            />

            {attachedImages.length > 0 ||
            attachedFiles.length > 0 ||
            pastedChunks.length > 0 ||
            quotedTexts.length > 0 ? (
              <div
                role="group"
                aria-label="Attached content"
                className="flex flex-col gap-2 rounded-2xl border border-border/70 bg-muted/20 p-2.5"
              >
                {attachedImages.length > 0 ? (
                  <ScrollArea className="w-full">
                    <div className="flex w-max flex-nowrap gap-2 px-0.5 pb-2">
                      {attachedImages.map((img, idx) => (
                        <div
                          key={img.id}
                          className="animate-in fade-in-0 zoom-in-95 duration-150 group/image relative flex w-20 shrink-0 flex-col gap-1 rounded-xl border border-border/70 bg-muted/40 p-1.5"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onOpenImageLightbox?.(
                                attachedImages.map((item) => ({
                                  kind: "image" as const,
                                  filename: item.filename,
                                  mediaType: item.mediaType,
                                  url: item.url,
                                })),
                                idx
                              )
                            }
                            aria-label={`Preview ${img.filename}`}
                            title="Click to preview image"
                            className="cursor-zoom-in rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={img.url}
                              alt={img.filename}
                              className="size-16 rounded-lg object-cover transition-opacity group-hover/image:opacity-85"
                            />
                          </button>
                          <span className="w-full truncate px-0.5 text-[10px] font-medium">
                            {img.filename}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachedImages((prev) =>
                                prev.filter((item) => item.id !== img.id)
                              )
                            }
                            className="absolute top-2 right-2 rounded-full bg-background/85 p-1 text-muted-foreground opacity-0 shadow-xs transition-opacity hover:text-foreground group-hover/image:opacity-100 focus:opacity-100"
                            aria-label={`Remove ${img.filename}`}
                          >
                            <X className="size-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <ScrollBar orientation="horizontal" />
                  </ScrollArea>
                ) : null}

                {attachedFiles.length > 0 ? (
                  <div className="flex flex-wrap gap-2 px-0.5">
                    {attachedFiles.map((file) => (
                      <div
                        key={file.id}
                        className="animate-in fade-in-0 zoom-in-95 duration-150 group inline-flex min-h-14 max-w-56 items-center gap-2 rounded-xl border border-border/70 bg-muted/40 px-2.5 py-2 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onOpenFilePreview?.({
                              filename: file.filename,
                              lang:
                                EXT_TO_LANG[file.extension] ??
                                (file.extension || "text"),
                              content: file.content,
                              sizeBytes: file.content.length,
                              kind: "file",
                            })
                          }
                          className="flex items-center gap-2 text-left hover:text-foreground"
                          title="Click to preview file"
                        >
                          <FileText className="size-3.5 shrink-0 text-emerald-500" />
                          <div className="min-w-0">
                            <p className="max-w-40 truncate font-medium leading-tight">
                              {file.filename}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              {(file.extension || "TXT").toUpperCase()} ·{" "}
                              {formatBytesLabel(file.content.length)}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setAttachedFiles((prev) =>
                              prev.filter((f) => f.id !== file.id)
                            )
                          }
                          className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label={`Remove file ${file.filename}`}
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                {pastedChunks.length > 0 ? (
                  <div className="flex flex-wrap gap-2 px-0.5">
                    {pastedChunks.map((chunk) => (
                      <div
                        key={chunk.id}
                        className="group inline-flex items-center gap-2 rounded-xl border border-border/70 bg-background/60 px-2.5 py-1.5 text-xs"
                      >
                        <button
                          type="button"
                          onClick={() => setPreviewChunk(chunk)}
                          className="flex items-center gap-2 text-left hover:text-foreground"
                          title="Click to preview pasted text"
                        >
                          <FileText className="size-3.5 shrink-0 text-sky-400" />
                          <div className="min-w-0">
                            <p className="max-w-36 truncate font-medium leading-tight">
                              {chunk.previewTitle}
                            </p>
                            <p className="text-[10px] text-muted-foreground">
                              TXT · {formatBytesLabel(chunk.content.length)}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPastedChunks((prev) =>
                              prev.filter((c) => c.id !== chunk.id)
                            )
                          }
                          className="rounded-full p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label="Remove pasted text"
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}

                {quotedTexts.length > 0 ? (
                  <div className="space-y-1 px-1">
                    {quotedTexts.map((quote, index) => (
                      <div
                        key={`${index}-${quote.length}`}
                        className="flex gap-2"
                      >
                        <blockquote className="min-w-0 flex-1 border-l-2 border-muted-foreground/35 py-0.5 pl-3 text-xs leading-relaxed text-muted-foreground">
                          <p className="line-clamp-4 whitespace-pre-wrap break-words">
                            {quote}
                          </p>
                        </blockquote>
                        <button
                          type="button"
                          onClick={() => onRemoveQuote(index)}
                          className="mt-0.5 rounded-full p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                          aria-label={`Remove quoted text ${index + 1}`}
                        >
                          <X className="size-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div
              className={cn(
                "rounded-2xl border bg-background px-2.5 py-2 shadow-md transition-colors focus-within:border-ring/50",
                isDragging ? "border-sky-500/60" : "border-border/80"
              )}
            >
              {isEditingPrompt ? (
                <div className="mb-1.5 flex items-center justify-between rounded-lg bg-muted/60 px-2.5 py-1 text-[11px] text-muted-foreground">
                  <span>Editing prompt — submitting creates a new branch</span>
                  <button
                    type="button"
                    onClick={onCancelEdit}
                    className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-background hover:text-foreground"
                  >
                    <X className="size-3" />
                    <span>Cancel</span>
                  </button>
                </div>
              ) : null}

              {hasUnsupportedImages ? (
                <div className="mb-2 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="size-3.5 shrink-0" />
                  <span>
                    Selected model &ldquo;{selectedModel}&rdquo; does not
                    support images. Remove attached images or switch to a
                    vision model.
                  </span>
                </div>
              ) : null}

              <div className="flex items-end gap-1">
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger
                      render={
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={isGenerating}
                          onClick={() => attachmentInputRef.current?.click()}
                          aria-label="Attach file or image"
                          className="mb-0.5 size-7 shrink-0 rounded-full text-muted-foreground transition-colors hover:bg-muted/70 hover:text-foreground"
                        >
                          <Plus className="size-3.5 shrink-0" />
                        </Button>
                      }
                    />
                    <TooltipContent side="top">
                      {supportsVision
                        ? "Upload docs or images (Max 512 KB text)"
                        : "Upload text or code files (Max 512 KB)"}
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>

                <Textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => {
                    isTypingRecentlyRef.current = true;
                    if (typingCooldownRef.current) {
                      clearTimeout(typingCooldownRef.current);
                    }
                    typingCooldownRef.current = setTimeout(() => {
                      isTypingRecentlyRef.current = false;
                    }, 1500);
                    autoResizeTextarea(e.target);
                    onInputChange(e.target.value);
                  }}
                  onPaste={handlePaste}
                  onKeyDown={handleKeyDown}
                  enterKeyHint="enter"
                  placeholder={
                    hasModel
                      ? `Message ${selectedModel}…`
                      : "Select or pull a model to begin…"
                  }
                  rows={1}
                  style={{ backgroundColor: "transparent" }}
                  className="min-h-9 max-h-48 min-w-0 flex-1 resize-none overflow-y-hidden border-0 bg-transparent px-1.5 py-2 text-sm leading-5 shadow-none focus-visible:ring-0"
                />

                <div className="mb-0.5 flex shrink-0 items-center">
                  {isGenerating ? (
                    <StopButton onStop={onStop} />
                  ) : (
                    <Button
                      type="submit"
                      size="icon-sm"
                      variant={canSend ? "default" : "secondary"}
                      disabled={!canSend}
                      aria-label="Send message"
                      className="size-7 rounded-full transition-colors enabled:active:scale-95"
                    >
                      <ArrowUp className="size-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </form>

          <div className="flex min-h-8 items-center justify-between gap-1.5 px-1">
            <ModelSelector
              value={selectedModel}
              onChange={onModelChange}
              models={availableModels}
              disabled={isGenerating}
            />

            {supportsThinking ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={isGenerating}
                aria-pressed={thinkEnabled}
                onClick={() => onThinkChange(!thinkEnabled)}
                className={cn(
                  "h-7 gap-1 rounded-md border border-transparent px-2 text-[11px] font-normal transition-colors",
                  thinkEnabled
                    ? "bg-sky-500/10 text-sky-500 hover:bg-sky-500/15 dark:text-sky-400"
                    : "bg-transparent text-muted-foreground hover:bg-muted/70 hover:text-foreground"
                )}
              >
                <Brain className="size-3 shrink-0" />
                <span>Think</span>
              </Button>
            ) : null}
          </div>

          {showOllamaContextBanner ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <div className="min-w-0 flex-1 space-y-2">
                  <p>
                    Content is ~{estimatedTokens.toLocaleString()} tokens, but
                    this conversation&apos;s context is{" "}
                    {effectiveNumCtx.toLocaleString()}. It may be truncated.
                  </p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { label: "Use 8k", value: 8192 },
                      { label: "Use 16k", value: 16384 },
                      { label: "Use 32k", value: 32768 },
                    ].map((preset) => (
                      <Button
                        key={preset.value}
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => {
                          setDismissedCtxSignature(ctxSignature);
                          onUpdateNumCtx?.(preset.value);
                        }}
                        className="h-6 border-amber-500/40 bg-background/60 px-2 text-[11px] hover:bg-background"
                      >
                        {preset.label}
                      </Button>
                    ))}
                    <Link
                      href="/settings"
                      className="ml-1 inline-flex items-center font-medium underline underline-offset-2 hover:opacity-80"
                    >
                      Settings →
                    </Link>
                  </div>
                  <p className="text-[11px] opacity-80">
                    (Changing context applies to this conversation only)
                  </p>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <Sheet
        open={Boolean(previewChunk)}
        onOpenChange={(open) => {
          if (!open) setPreviewChunk(null);
        }}
      >
        <SheetContent side="right" className="w-full sm:max-w-lg">
          <SheetHeader>
            <SheetTitle className="truncate text-sm">
              {previewChunk?.previewTitle ?? "Pasted text"}
            </SheetTitle>
          </SheetHeader>
          {previewChunk ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3 px-4 pb-4">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{previewChunk.content.length.toLocaleString()} chars</span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => handleInlinePaste(previewChunk)}
                >
                  Paste inline
                </Button>
              </div>
              <pre className="flex-1 overflow-auto rounded-xl border border-border bg-muted/30 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                {previewChunk.content}
              </pre>
            </div>
          ) : null}
        </SheetContent>
      </Sheet>
    </>
  );
}
