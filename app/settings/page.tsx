import type { Metadata } from "next";
import { SettingsForm } from "@/components/settings/settings-form";
import { requirePageSession } from "@/lib/auth/server";
import { listCachedModels } from "@/lib/db/models";
import { getAllSettingsForRender } from "@/lib/db/settings";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Settings",
};

export default async function SettingsPage() {
  await requirePageSession();

  const [initialSettings, initialModels] = await Promise.all([
    getAllSettingsForRender(),
    listCachedModels(),
  ]);

  return (
    <SettingsForm
      initialSettings={initialSettings}
      initialModels={initialModels}
    />
  );
}
