"use client";

import { Check, Loader2, Play, Square, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  DEFAULT_TTS_SAMPLE_TEXT,
  PIPER_VOICES,
  type TtsVoiceId,
} from "@/lib/tts/voices";
import { cn } from "@/lib/utils";

interface TtsVoiceSelectorProps {
  value: TtsVoiceId;
  onChange: (voiceId: TtsVoiceId) => void;
}

export function TtsVoiceSelector({ value, onChange }: TtsVoiceSelectorProps) {
  const [sampleText, setSampleText] = useState(DEFAULT_TTS_SAMPLE_TEXT);
  const [testingVoiceId, setTestingVoiceId] = useState<TtsVoiceId | null>(null);
  const [playingVoiceId, setPlayingVoiceId] = useState<TtsVoiceId | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeUrlRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeAttribute("src");
      }
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
      }
    };
  }, []);

  function stopSample() {
    abortRef.current?.abort();
    abortRef.current = null;
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setTestingVoiceId(null);
    setPlayingVoiceId(null);
  }

  async function testVoice(voiceId: TtsVoiceId) {
    if (playingVoiceId === voiceId) {
      stopSample();
      return;
    }

    stopSample();

    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = "auto";
      audio.muted = false;
      audio.volume = 1;
      audio.addEventListener("ended", () => setPlayingVoiceId(null));
      audio.addEventListener("error", () => setPlayingVoiceId(null));
      audioRef.current = audio;
    }

    const audio = audioRef.current;
    // Prime audio element synchronously on click for mobile/PWA playback.
    audio.muted = true;
    audio.play().catch(() => {});
    audio.pause();
    audio.muted = false;

    const controller = new AbortController();
    abortRef.current = controller;
    setTestingVoiceId(voiceId);

    try {
      const res = await fetch("/api/tts/sample", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          voiceId,
          text: sampleText.trim() || DEFAULT_TTS_SAMPLE_TEXT,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        let message = `Sample failed (${res.status})`;
        try {
          const errJson = (await res.json()) as { error?: { message?: string } };
          if (errJson.error?.message) message = errJson.error.message;
        } catch {
          // Ignore non-JSON error
        }
        throw new Error(message);
      }

      const blob = await res.blob();
      if (controller.signal.aborted) return;

      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
      }
      const url = URL.createObjectURL(blob);
      activeUrlRef.current = url;

      audio.src = url;
      audio.load();
      await audio.play();
      if (!controller.signal.aborted) {
        setPlayingVoiceId(voiceId);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      toast.error(
        err instanceof Error ? err.message : "Failed to play voice sample."
      );
      setPlayingVoiceId(null);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setTestingVoiceId(null);
    }
  }

  return (
    <div className="space-y-3 pt-2">
      <div className="flex items-center justify-between gap-2">
        <div>
          <Label className="flex items-center gap-1.5 text-sm">
            <Volume2 className="size-3.5 text-muted-foreground" />
            <span>Read-aloud voice (Piper)</span>
          </Label>
          <p className="text-xs text-muted-foreground">
            Choose a local Piper voice and preview a sample before reading
            messages aloud.
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        <Label
          htmlFor="tts-sample-text"
          className="text-[11px] font-normal text-muted-foreground"
        >
          Sample phrase
        </Label>
        <Input
          id="tts-sample-text"
          value={sampleText}
          onChange={(e) => setSampleText(e.target.value)}
          maxLength={300}
          placeholder={DEFAULT_TTS_SAMPLE_TEXT}
          className="h-8 text-xs"
        />
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {PIPER_VOICES.map((voice) => {
          const isSelected = value === voice.id;
          const isLoading = testingVoiceId === voice.id;
          const isPlaying = playingVoiceId === voice.id;

          return (
            <div
              key={voice.id}
              role="button"
              tabIndex={0}
              onClick={() => onChange(voice.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onChange(voice.id);
                }
              }}
              className={cn(
                "flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer",
                isSelected
                  ? "border-primary bg-primary/5"
                  : "border-border hover:bg-accent/50"
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-medium">{voice.label}</span>
                  <Badge
                    variant="secondary"
                    className="h-4 px-1 text-[10px] font-normal"
                  >
                    {voice.locale}
                  </Badge>
                  <Badge
                    variant={voice.quality === "High" ? "default" : "outline"}
                    className="h-4 px-1 text-[10px] font-normal"
                  >
                    {voice.quality}
                  </Badge>
                  {isSelected ? (
                    <Check className="size-3 text-primary" />
                  ) : null}
                </div>
                <p className="truncate text-[11px] text-muted-foreground">
                  {voice.description}
                </p>
              </div>

              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={isLoading}
                onClick={(e) => {
                  e.stopPropagation();
                  void testVoice(voice.id);
                }}
                aria-label={
                  isPlaying
                    ? `Stop ${voice.label} sample`
                    : `Test ${voice.label} sample`
                }
                className="shrink-0 gap-1"
              >
                {isLoading ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : isPlaying ? (
                  <Square className="size-2.5 fill-current" />
                ) : (
                  <Play className="size-2.5 fill-current" />
                )}
                <span>{isPlaying ? "Stop" : "Test"}</span>
              </Button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
