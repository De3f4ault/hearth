import { synthesizePcm } from "./engine";
import { chunkIntoSentences, prepareTextForTts } from "./text";
import { DEFAULT_TTS_VOICE, type TtsVoiceId } from "./voices";

/**
 * Reusable Phase 2 building block: synthesizes a single cleaned sentence.
 */
export async function synthesizeSentence(
  sentence: string,
  voiceId: TtsVoiceId = DEFAULT_TTS_VOICE
): Promise<{ pcm: Float32Array; sampleRate: number }> {
  const trimmed = sentence.trim();
  if (!trimmed) {
    throw new Error("Cannot synthesize an empty sentence.");
  }
  return synthesizePcm(trimmed, voiceId);
}

/**
 * Encodes mono 32-bit float PCM samples [-1, 1] into a 16-bit PCM WAV Buffer.
 */
function encodeWav16(samples: Float32Array, sampleRate: number): Buffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * 2;
  const buffer = Buffer.allocUnsafe(44 + dataSize);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // Subchunk1Size (PCM)
  buffer.writeUInt16LE(1, 20); // AudioFormat (1 = PCM)
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    buffer.writeInt16LE(Math.round(int16), 44 + i * 2);
  }

  return buffer;
}

/**
 * Strips markdown, chunks into sentences, synthesizes sequentially, and
 * returns a single concatenated 16-bit mono WAV Buffer.
 */
export async function synthesizeMessageAudio(
  markdown: string,
  voiceId: TtsVoiceId = DEFAULT_TTS_VOICE
): Promise<Buffer> {
  const cleaned = prepareTextForTts(markdown);
  const chunks = chunkIntoSentences(cleaned);

  if (chunks.length === 0) {
    throw new EmptyTtsContentError("Message contains no speakable text.");
  }

  const segments: Float32Array[] = [];
  let sampleRate = 22050;
  let totalSamples = 0;

  for (const chunk of chunks) {
    const result = await synthesizeSentence(chunk, voiceId);
    sampleRate = result.sampleRate;
    if (result.pcm.length > 0) {
      segments.push(result.pcm);
      totalSamples += result.pcm.length;
    }
  }

  if (totalSamples === 0) {
    throw new EmptyTtsContentError("Message produced no speakable audio.");
  }

  const combined = new Float32Array(totalSamples);
  let offset = 0;
  for (const seg of segments) {
    combined.set(seg, offset);
    offset += seg.length;
  }

  return encodeWav16(combined, sampleRate);
}

export class EmptyTtsContentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EmptyTtsContentError";
  }
}
