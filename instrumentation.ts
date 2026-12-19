export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const [
      { sweepStaleStreams },
      { syncCloudModelsToCache },
      { getSetting },
      { ensureTtsReady },
      { pruneTtsCache },
    ] = await Promise.all([
      import("@/lib/db/messages"),
      import("@/lib/db/models"),
      import("@/lib/db/settings"),
      import("@/lib/tts/engine"),
      import("@/lib/tts/cache"),
    ]);
    await Promise.all([
      sweepStaleStreams().catch((err) => {
        console.error("[instrumentation] sweepStaleStreams failed:", err);
      }),
      syncCloudModelsToCache().catch((err) => {
        console.error("[instrumentation] syncCloudModelsToCache failed:", err);
      }),
      pruneTtsCache().catch((err) => {
        console.warn("[instrumentation] pruneTtsCache failed:", err);
      }),
      getSetting("ttsVoice")
        .then((voiceId) => ensureTtsReady(voiceId))
        .catch((err) => {
          console.warn("[instrumentation] ensureTtsReady skipped/failed:", err);
        }),
    ]);
  }
}
