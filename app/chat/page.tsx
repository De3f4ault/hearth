import { ChatPanel } from "@/components/chat/chat-panel";
import { listCachedModels } from "@/lib/db/models";
import { getSetting } from "@/lib/db/settings";

export const dynamic = "force-dynamic";

export default async function NewChatPage() {
  const [defaultModel, cachedModels] = await Promise.all([
    getSetting("defaultModel"),
    listCachedModels(),
  ]);

  return (
    <ChatPanel
      key="new"
      defaultModel={defaultModel}
      initialModels={cachedModels}
    />
  );
}
