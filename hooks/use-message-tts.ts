"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

export type MessageTtsStatus = "idle" | "loading" | "playing" | "paused";

interface TtsPlaybackState {
  activeMessageId: string | null;
  status: MessageTtsStatus;
}

export function useMessageTts(conversationId?: string | null) {
  const [state, setState] = useState<TtsPlaybackState>({
    activeMessageId: null,
    status: "idle",
  });

  const stateRef = useRef<TtsPlaybackState>(state);
  stateRef.current = state;

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const blobUrlsRef = useRef<Map<string, string>>(new Map());
  const abortRef = useRef<AbortController | null>(null);

  const stopAndClearPlayback = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;

    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }

    setState({ activeMessageId: null, status: "idle" });
  }, []);

  const revokeAllBlobs = useCallback(() => {
    for (const url of blobUrlsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    blobUrlsRef.current.clear();
  }, []);

  // Reset playback and cached blobs when switching conversations.
  useEffect(() => {
    stopAndClearPlayback();
    revokeAllBlobs();
  }, [conversationId, stopAndClearPlayback, revokeAllBlobs]);

  // Cleanup on unmount.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      const audio = audioRef.current;
      if (audio) {
        audio.pause();
        audio.removeAttribute("src");
      }
      revokeAllBlobs();
    };
  }, [revokeAllBlobs]);

  const getAudioElement = useCallback((): HTMLAudioElement => {
    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = "auto";
      audio.muted = false;
      audio.volume = 1;
      audio.addEventListener("ended", () => {
        setState({ activeMessageId: null, status: "idle" });
      });
      audio.addEventListener("error", () => {
        setState((prev) =>
          prev.status === "idle" ? prev : { activeMessageId: null, status: "idle" }
        );
      });
      audioRef.current = audio;
    }
    return audioRef.current;
  }, []);

  const toggleMessageTts = useCallback(
    async (messageId: string) => {
      const current = stateRef.current;
      const audio = getAudioElement();

      // Toggle pause/resume on the currently active message without re-fetching.
      if (current.activeMessageId === messageId) {
        if (current.status === "playing") {
          audio.pause();
          setState({ activeMessageId: messageId, status: "paused" });
          return;
        }
        if (current.status === "paused") {
          try {
            await audio.play();
            setState({ activeMessageId: messageId, status: "playing" });
          } catch (err) {
            toast.error(
              err instanceof Error ? err.message : "Failed to resume audio playback."
            );
            setState({ activeMessageId: null, status: "idle" });
          }
          return;
        }
        if (current.status === "loading") {
          return;
        }
      }

      // Stop any other active message or in-flight synthesis request.
      abortRef.current?.abort();
      abortRef.current = null;
      audio.pause();

      // Reuse cached blob URL for this message if already fetched.
      const cachedUrl = blobUrlsRef.current.get(messageId);
      if (cachedUrl) {
        audio.src = cachedUrl;
        audio.load();
        try {
          await audio.play();
          setState({ activeMessageId: messageId, status: "playing" });
        } catch (err) {
          toast.error(
            err instanceof Error ? err.message : "Failed to play synthesized audio."
          );
          setState({ activeMessageId: null, status: "idle" });
        }
        return;
      }

      // Prime audio element synchronously during user gesture so mobile browsers
      // allow playback after an async /api/tts fetch completes.
      audio.muted = true;
      audio.play().catch(() => {});
      audio.pause();
      audio.muted = false;

      // Fetch synthesized WAV from /api/tts.
      const controller = new AbortController();
      abortRef.current = controller;
      setState({ activeMessageId: messageId, status: "loading" });

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messageId }),
          signal: controller.signal,
        });

        if (!res.ok) {
          let message = `TTS request failed (${res.status})`;
          try {
            const errJson = (await res.json()) as {
              error?: { message?: string };
            };
            if (errJson.error?.message) {
              message = errJson.error.message;
            }
          } catch {
            // Non-JSON error body
          }
          throw new Error(message);
        }

        const blob = await res.blob();
        if (controller.signal.aborted) {
          return;
        }

        const objectUrl = URL.createObjectURL(blob);
        blobUrlsRef.current.set(messageId, objectUrl);

        audio.src = objectUrl;
        audio.load();
        await audio.play();
        if (!controller.signal.aborted) {
          setState({ activeMessageId: messageId, status: "playing" });
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        toast.error(
          err instanceof Error ? err.message : "Failed to synthesize speech."
        );
        setState({ activeMessageId: null, status: "idle" });
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null;
        }
      }
    },
    [getAudioElement]
  );

  return {
    activeTtsMessageId: state.activeMessageId,
    activeTtsStatus: state.status,
    toggleMessageTts,
  };
}
