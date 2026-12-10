export interface ParsedAttachedFile {
  filename: string;
  lang: string;
  content: string;
  sizeBytes: number;
  kind: "file" | "pasted";
}

export interface AttachedImagePreview {
  filename: string;
  mediaType: string;
  url: string;
  kind: "image";
}

export type PreviewAttachment = ParsedAttachedFile | AttachedImagePreview;

const BLOCK_REGEX =
  /\[(File|Pasted):\s*([^\]]+)\]\n(`{3,})([^\n]*)\n([\s\S]*?)\n\3(?=\n|$)/g;

/**
 * Extracts `[File: ...]` and `[Pasted: ...]` fenced blocks injected by
 * MessageInput so the user bubble can render compact cards and open them in
 * the side viewer instead of spilling raw file contents inline.
 */
export function parseUserMessageAttachments(rawText: string): {
  attachments: ParsedAttachedFile[];
  promptText: string;
} {
  if (!rawText.includes("[File:") && !rawText.includes("[Pasted:")) {
    return { attachments: [], promptText: rawText };
  }

  const attachments: ParsedAttachedFile[] = [];
  const remaining = rawText.replace(
    BLOCK_REGEX,
    (
      _match,
      kindLabel: string,
      filename: string,
      _fence: string,
      lang: string,
      content: string
    ) => {
      attachments.push({
        filename: filename.trim(),
        lang: (lang ?? "").trim() || "text",
        content,
        sizeBytes: new Blob([content]).size,
        kind: kindLabel === "Pasted" ? "pasted" : "file",
      });
      return "";
    }
  );

  return {
    attachments,
    promptText: remaining.replace(/^\s+|\s+$/g, ""),
  };
}

export function formatAttachmentSize(bytes: number): string {
  const kb = bytes / 1024;
  return kb >= 1 ? `${kb.toFixed(1)} KB` : `${bytes} B`;
}
