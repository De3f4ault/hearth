import fs from "node:fs";
import path from "node:path";
import { PassThrough, Readable } from "node:stream";
import * as archiver from "archiver";
import { apiFail } from "@/lib/api-response";
import { requireSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db/prisma";

export const dynamic = "force-dynamic";

function resolveDatabasePath(): string {
  const rawUrl = process.env.DATABASE_URL?.trim();
  if (rawUrl && rawUrl.startsWith("file:")) {
    const filePath = rawUrl.slice("file:".length).split("?")[0];
    if (filePath) {
      return path.isAbsolute(filePath)
        ? filePath
        : path.resolve(process.cwd(), filePath);
    }
  }
  return path.join(process.cwd(), "data", "hearth.db");
}

export async function GET() {
  const authError = await requireSession();
  if (authError) return authError;

  const dbPath = resolveDatabasePath();
  if (!fs.existsSync(dbPath)) {
    return apiFail(
      { code: "NOT_FOUND", message: "Database file not found on disk." },
      404
    );
  }

  try {
    // Flush all pending WAL pages into hearth.db before streaming.
    await prisma.$executeRawUnsafe("PRAGMA wal_checkpoint(TRUNCATE);");

    const passThrough = new PassThrough();
    const archive = new archiver.ZipArchive({ zlib: { level: 6 } });

    archive.on("warning", (err: Error & { code?: string }) => {
      if (err.code !== "ENOENT") {
        passThrough.destroy(err);
      }
    });

    archive.on("error", (err: Error) => {
      passThrough.destroy(err);
    });

    archive.pipe(passThrough);

    archive.append(fs.createReadStream(dbPath), { name: "hearth.db" });
    archive.append(
      JSON.stringify(
        {
          app: "Hearth",
          version: "1.7.0",
          exportedAt: new Date().toISOString(),
        },
        null,
        2
      ),
      { name: "metadata.json" }
    );

    void archive.finalize();

    const webStream = Readable.toWeb(passThrough) as ReadableStream<Uint8Array>;
    const filename = `hearth-backup-${Date.now()}.zip`;

    return new Response(webStream, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return apiFail(
      {
        code: "INTERNAL_ERROR",
        message:
          err instanceof Error ? err.message : "Failed to export database",
      },
      500
    );
  }
}
