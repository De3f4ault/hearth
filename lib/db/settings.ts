import { cache } from "react";
import { DEFAULT_SETTINGS } from "@/config/defaults";
import {
  SETTING_KEYS,
  parseStoredSetting,
  validateSettingValue,
  type PatchSettingsInput,
  type SettingKey,
  type SettingsMap,
} from "@/lib/validation/settings";
import { prisma } from "./prisma";

function assignSetting<K extends SettingKey>(
  target: SettingsMap,
  key: K,
  value: SettingsMap[K]
): void {
  target[key] = value;
}

export async function getSetting<K extends SettingKey>(
  key: K
): Promise<SettingsMap[K]> {
  const row = await prisma.setting.findUnique({ where: { key } });
  if (!row) {
    return DEFAULT_SETTINGS[key];
  }

  const parsed = parseStoredSetting(key, row.value);
  return parsed.ok ? parsed.value : DEFAULT_SETTINGS[key];
}

export async function getRawStoredSetting(key: SettingKey): Promise<string | null> {
  const row = await prisma.setting.findUnique({ where: { key } });
  return row ? row.value : null;
}

export async function getAllSettings(): Promise<SettingsMap> {
  const rows = await prisma.setting.findMany();
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const result: SettingsMap = { ...DEFAULT_SETTINGS };

  for (const key of SETTING_KEYS) {
    const raw = byKey.get(key);
    if (raw === undefined) continue;
    const parsed = parseStoredSetting(key, raw);
    if (parsed.ok) {
      assignSetting(result, key, parsed.value);
    }
  }

  return result;
}

export const getAllSettingsForRender = cache(getAllSettings);

export async function setSetting<K extends SettingKey>(
  key: K,
  value: SettingsMap[K]
): Promise<SettingsMap[K]> {
  const validated = validateSettingValue(key, value);
  if (!validated.ok) {
    throw new Error(`Invalid value for setting "${key}"`);
  }

  const encoded = JSON.stringify(validated.value);
  await prisma.setting.upsert({
    where: { key },
    create: { key, value: encoded },
    update: { value: encoded },
  });

  return validated.value;
}

export async function updateSettings(
  input: PatchSettingsInput
): Promise<SettingsMap> {
  const inputRecord = input as Partial<Record<SettingKey, SettingsMap[SettingKey]>>;

  await prisma.$transaction(async (tx) => {
    for (const key of SETTING_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(inputRecord, key)) continue;
      const value = inputRecord[key];
      if (value === undefined) continue;

      const validated = validateSettingValue(key, value);
      if (!validated.ok) {
        throw new Error(`Invalid value for setting "${key}"`);
      }

      const encoded = JSON.stringify(validated.value);
      await tx.setting.upsert({
        where: { key },
        create: { key, value: encoded },
        update: { value: encoded },
      });
    }
  });

  return getAllSettings();
}
