import type { Metadata } from "next";
import { SettingsForm } from "@/components/settings/settings-form";
import { listCachedModels } from "@/lib/db/models";
import { getAllSettings } from "@/lib/db/settings";

export const metadata: Metadata = {
  title: "Settings",
};

export default async function SettingsPage() {
  const [initialSettings, initialModels] = await Promise.all([
    getAllSettings(),
    listCachedModels(),
  ]);

  return (
    <SettingsForm
      initialSettings={initialSettings}
      initialModels={initialModels}
    />
  );
}
