import { getProviderStatuses } from "@/lib/ai/registry";
import { listCachedModels } from "@/lib/db/models";
import { getSetting } from "@/lib/db/settings";
import { ModelsView } from "@/components/models/models-view";

export default async function ModelsPage() {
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
