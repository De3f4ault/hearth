import { z } from "zod";
import { PROVIDERS } from "@/lib/ai/registry";
import type { Model } from "@/lib/generated/prisma/client";
import { prisma } from "./prisma";
import type { OllamaTagModel, SerializedModel } from "@/types/ollama";

const capabilitiesSchema = z.array(z.string());

function parseCapabilities(raw: string | null): string[] {
  if (raw === null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    const validated = capabilitiesSchema.safeParse(parsed);
    return validated.success ? validated.data : [];
  } catch {
    return [];
  }
}

export function serializeModel(model: Model): SerializedModel {
  return {
    id: model.id,
    name: model.name,
    provider: model.provider,
    family: model.family,
    parameterSize: model.parameterSize,
    quantizationLevel: model.quantizationLevel,
    size: model.size !== null ? model.size.toString() : null,
    digest: model.digest,
    capabilities: parseCapabilities(model.capabilities),
    modifiedAt: model.modifiedAt ? model.modifiedAt.toISOString() : null,
    lastSyncedAt: model.lastSyncedAt.toISOString(),
  };
}

export async function listCachedModels(): Promise<SerializedModel[]> {
  const rows = await prisma.model.findMany({
    orderBy: [{ provider: "asc" }, { name: "asc" }],
  });
  return rows.map(serializeModel);
}

export async function getCachedModel(
  provider: string,
  name: string
): Promise<SerializedModel | null> {
  const row = await prisma.model.findUnique({
    where: { provider_name: { provider, name } },
  });
  return row ? serializeModel(row) : null;
}

export async function findCachedModelByName(
  name: string
): Promise<SerializedModel | null> {
  const row = await prisma.model.findFirst({ where: { name } });
  return row ? serializeModel(row) : null;
}

function parseModifiedAt(raw?: string): Date | null {
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

export async function syncModelsToCache(
  ollamaModels: OllamaTagModel[]
): Promise<SerializedModel[]> {
  const syncedAt = new Date();
  const ollamaNames = ollamaModels.map((m) => m.name);

  const rows = await prisma.$transaction(async (tx) => {
    // 1. Prune only Ollama models no longer present (never touch cloud models)
    await tx.model.deleteMany({
      where: {
        provider: "ollama",
        ...(ollamaNames.length > 0 ? { name: { notIn: ollamaNames } } : {}),
      },
    });

    // 2. Upsert each Ollama model under composite key (provider, name)
    for (const tag of ollamaModels) {
      const data = {
        provider: "ollama",
        family: tag.details?.family ?? null,
        parameterSize: tag.details?.parameter_size ?? null,
        quantizationLevel: tag.details?.quantization_level ?? null,
        size:
          typeof tag.size === "number" && Number.isFinite(tag.size)
            ? BigInt(Math.trunc(tag.size))
            : null,
        digest: tag.digest ?? null,
        capabilities: JSON.stringify(tag.capabilities ?? []),
        modifiedAt: parseModifiedAt(tag.modified_at),
        lastSyncedAt: syncedAt,
      };

      await tx.model.upsert({
        where: { provider_name: { provider: "ollama", name: tag.name } },
        create: { name: tag.name, ...data },
        update: data,
      });
    }

    return tx.model.findMany({
      orderBy: [{ provider: "asc" }, { name: "asc" }],
    });
  });

  return rows.map(serializeModel);
}

export async function syncCloudModelsToCache(): Promise<SerializedModel[]> {
  const syncedAt = new Date();
  const cloudAdapters = PROVIDERS.filter((p) => !p.isLocal);
  const discovered = (
    await Promise.all(
      cloudAdapters.map(async (adapter) => {
        const configured = await adapter.isConfigured();
        if (!configured) return [];
        return adapter.fetchModels();
      })
    )
  ).flat();

  const rows = await prisma.$transaction(async (tx) => {
    for (const adapter of cloudAdapters) {
      const adapterModels = discovered.filter((m) => m.provider === adapter.id);
      const names = adapterModels.map((m) => m.name);

      await tx.model.deleteMany({
        where: {
          provider: adapter.id,
          ...(names.length > 0 ? { name: { notIn: names } } : {}),
        },
      });

      for (const m of adapterModels) {
        const data = {
          provider: m.provider,
          family: m.family ?? null,
          parameterSize: m.parameterSize ?? null,
          quantizationLevel: m.quantizationLevel ?? null,
          size:
            typeof m.size === "number" && Number.isFinite(m.size)
              ? BigInt(Math.trunc(m.size))
              : null,
          capabilities: JSON.stringify(m.capabilities ?? []),
          lastSyncedAt: syncedAt,
        };

        await tx.model.upsert({
          where: { provider_name: { provider: m.provider, name: m.name } },
          create: { name: m.name, ...data },
          update: data,
        });
      }
    }

    return tx.model.findMany({
      orderBy: [{ provider: "asc" }, { name: "asc" }],
    });
  });

  return rows.map(serializeModel);
}

export async function deleteCachedModel(
  name: string,
  provider = "ollama"
): Promise<void> {
  await prisma.model.deleteMany({
    where: { provider, name },
  });
}
