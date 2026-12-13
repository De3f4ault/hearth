import { getProviderStatuses } from "@/lib/ai/registry";
import { requirePageSession } from "@/lib/auth/server";
import { listCachedModels } from "@/lib/db/models";
import { getSetting } from "@/lib/db/settings";
import { ModelsView } from "@/components/models/models-view";

export const dynamic = "force-dynamic";

export default async function ModelsPage() {
  await requirePageSession();

  const [initialModels, defaultModel] = await Promise.all([
    listCachedModels(),
    getSetting("defaultModel"),
  ]);
  const providerStatuses = getProviderStatuses();

  return (
    <ModelsView
      initialModels={initialModels}
      initialDefaultModel={defaultModel}
      providerStatuses={providerStatuses}
    />
  );
}
