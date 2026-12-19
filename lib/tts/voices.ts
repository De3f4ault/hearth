export const TTS_VOICE_IDS = [
  "en_US-lessac-high",
  "en_US-lessac-medium",
  "en_US-amy-medium",
  "en_US-ryan-medium",
  "en_GB-alba-medium",
] as const;

export type TtsVoiceId = (typeof TTS_VOICE_IDS)[number];

export const DEFAULT_TTS_VOICE: TtsVoiceId = "en_US-lessac-medium";

export interface TtsVoiceInfo {
  id: TtsVoiceId;
  label: string;
  locale: string;
  quality: "Medium" | "High";
  description: string;
}

export const PIPER_VOICES: readonly TtsVoiceInfo[] = [
  {
    id: "en_US-lessac-high",
    label: "Lessac",
    locale: "en-US",
    quality: "High",
    description: "Smoother, higher-detail neutral American English (~114 MB)",
  },
  {
    id: "en_US-lessac-medium",
    label: "Lessac",
    locale: "en-US",
    quality: "Medium",
    description: "Clear, fast neutral American English (~60 MB)",
  },
  {
    id: "en_US-amy-medium",
    label: "Amy",
    locale: "en-US",
    quality: "Medium",
    description: "Warm female American English",
  },
  {
    id: "en_US-ryan-medium",
    label: "Ryan",
    locale: "en-US",
    quality: "Medium",
    description: "Natural male American English",
  },
  {
    id: "en_GB-alba-medium",
    label: "Alba",
    locale: "en-GB",
    quality: "Medium",
    description: "Warm British / Scottish English",
  },
] as const;

export const DEFAULT_TTS_SAMPLE_TEXT =
  "Hearth runs local Piper text-to-speech on port 3000 with over 4x real-time throughput.";
