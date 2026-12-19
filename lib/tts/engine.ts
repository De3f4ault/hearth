import fs from "node:fs/promises";
import path from "node:path";
import * as ort from "onnxruntime-node";
import { phonemize } from "phonemizer";
import { DEFAULT_TTS_VOICE, type TtsVoiceId } from "./voices";

// Tuned VITS inference scales applied uniformly across all Piper voices:
// - Lower noise_scale (0.5 vs default 0.667) reduces pitch jitter/buzziness.
// - Slightly higher length_scale (1.06) slows cadence ~6% for clearer technical speech.
export const PIPER_NOISE_SCALE = 0.5;
export const PIPER_LENGTH_SCALE = 1.06;

interface PiperModelConfig {
  audio: {
    sample_rate: number;
  };
  espeak?: {
    voice?: string;
  };
  inference: {
    noise_scale: number;
    length_scale: number;
    noise_w: number;
  };
  phoneme_id_map: Record<string, number[]>;
}

interface PiperEngineInstance {
  voiceId: TtsVoiceId;
  session: ort.InferenceSession;
  config: PiperModelConfig;
}

interface TtsGlobalState {
  instance?: PiperEngineInstance;
  loadingVoiceId?: TtsVoiceId | null;
  initPromise?: Promise<PiperEngineInstance> | null;
}

const globalForTts = globalThis as typeof globalThis & {
  __hearthTts?: TtsGlobalState;
};

function getState(): TtsGlobalState {
  if (!globalForTts.__hearthTts) {
    globalForTts.__hearthTts = {};
  }
  return globalForTts.__hearthTts;
}

export function getPiperModelPaths(voiceId: TtsVoiceId = DEFAULT_TTS_VOICE): {
  modelPath: string;
  configPath: string;
} {
  const configuredDir = process.env.PIPER_MODEL_DIR?.trim();
  const baseDir = configuredDir
    ? path.resolve(configuredDir)
    : path.join(process.cwd(), "data", "models", "piper");
  const modelName = `${voiceId}.onnx`;
  const modelPath = path.join(baseDir, modelName);
  return {
    modelPath,
    configPath: `${modelPath}.json`,
  };
}

function textToPhonemeIds(
  phonemeStr: string,
  phonemeIdMap: Record<string, number[]>
): BigInt64Array {
  const startId = phonemeIdMap["^"]?.[0] ?? 1;
  const padId = phonemeIdMap["_"]?.[0] ?? 0;
  const endId = phonemeIdMap["$"]?.[0] ?? 2;

  const ids: number[] = [startId, padId];
  for (const ch of phonemeStr) {
    const mapped = phonemeIdMap[ch];
    if (mapped && mapped.length > 0) {
      ids.push(mapped[0], padId);
    }
  }
  ids.push(endId);
  return BigInt64Array.from(ids, (n) => BigInt(n));
}

async function runInference(
  engine: PiperEngineInstance,
  text: string
): Promise<{ pcm: Float32Array; sampleRate: number }> {
  const voice = engine.config.espeak?.voice ?? "en-us";
  const ipaLines = await phonemize(text, voice);
  const ipa = ipaLines.join(" ").trim();

  if (!ipa) {
    return {
      pcm: new Float32Array(0),
      sampleRate: engine.config.audio.sample_rate,
    };
  }

  const ids = textToPhonemeIds(ipa, engine.config.phoneme_id_map);
  const inputTensor = new ort.Tensor("int64", ids, [1, ids.length]);
  const lengthsTensor = new ort.Tensor(
    "int64",
    BigInt64Array.from([BigInt(ids.length)]),
    [1]
  );
  const scalesTensor = new ort.Tensor(
    "float32",
    Float32Array.from([
      PIPER_NOISE_SCALE,
      PIPER_LENGTH_SCALE,
      engine.config.inference.noise_w,
    ]),
    [3]
  );

  const outputs = await engine.session.run({
    input: inputTensor,
    input_lengths: lengthsTensor,
    scales: scalesTensor,
  });

  const outputTensor = outputs.output;
  if (!outputTensor) {
    throw new Error("Piper ONNX session returned no output tensor.");
  }

  const raw = outputTensor.data as Float32Array;
  return {
    pcm: new Float32Array(raw),
    sampleRate: engine.config.audio.sample_rate,
  };
}

async function loadAndWarmEngine(
  voiceId: TtsVoiceId
): Promise<PiperEngineInstance> {
  const state = getState();
  const { modelPath, configPath } = getPiperModelPaths(voiceId);

  const [configRaw, session] = await Promise.all([
    fs.readFile(configPath, "utf8"),
    ort.InferenceSession.create(modelPath, {
      executionProviders: ["cpu"],
    }),
  ]);

  const config = JSON.parse(configRaw) as PiperModelConfig;
  const engine: PiperEngineInstance = { voiceId, session, config };

  // One silent warm-up inference (discard output) to prime ONNX Runtime buffers.
  await runInference(engine, "Warm up.");

  // Release previous voice session if switching voices to keep RSS bounded.
  const previous = state.instance;
  state.instance = engine;
  if (previous && previous.session !== session) {
    void previous.session.release().catch(() => {});
  }

  return engine;
}

/**
 * Returns the warm Piper ONNX engine singleton for the requested voice,
 * loading and warming it once if needed. Concurrent callers for the same
 * voice share the in-flight initialization promise.
 */
export async function ensureTtsReady(
  voiceId: TtsVoiceId = DEFAULT_TTS_VOICE
): Promise<PiperEngineInstance> {
  const state = getState();
  if (state.instance && state.instance.voiceId === voiceId) {
    return state.instance;
  }

  if (state.initPromise && state.loadingVoiceId === voiceId) {
    return state.initPromise;
  }

  // Wait for any other in-flight init to settle before switching voice.
  const prevInit = state.initPromise;
  const nextPromise = (async () => {
    if (prevInit) {
      await prevInit.catch(() => {});
    }
    if (state.instance && state.instance.voiceId === voiceId) {
      return state.instance;
    }
    return loadAndWarmEngine(voiceId);
  })().catch((err) => {
    if (state.initPromise === nextPromise) {
      state.initPromise = null;
      state.loadingVoiceId = null;
    }
    throw err;
  });

  state.loadingVoiceId = voiceId;
  state.initPromise = nextPromise;
  return nextPromise;
}

/**
 * Synthesizes a single cleaned sentence/chunk into 32-bit float PCM samples.
 * Per-call failures do not invalidate the warm singleton.
 */
export async function synthesizePcm(
  text: string,
  voiceId: TtsVoiceId = DEFAULT_TTS_VOICE
): Promise<{ pcm: Float32Array; sampleRate: number }> {
  const engine = await ensureTtsReady(voiceId);
  return runInference(engine, text);
}
