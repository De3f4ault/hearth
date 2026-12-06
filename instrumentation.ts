export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const [{ sweepStaleStreams }, { syncCloudModelsToCache }] = await Promise.all([
      import("@/lib/db/messages"),
      import("@/lib/db/models"),
    ]);
    await Promise.all([
      sweepStaleStreams().catch((err) => {
        console.error("[instrumentation] sweepStaleStreams failed:", err);
      }),
      syncCloudModelsToCache().catch((err) => {
        console.error("[instrumentation] syncCloudModelsToCache failed:", err);
      }),
    ]);
  }
}
