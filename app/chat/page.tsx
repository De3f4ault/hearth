import { notFound } from "next/navigation";
import { ChatPanel } from "@/components/chat/chat-panel";
import { requirePageSession } from "@/lib/auth/server";
import { listCachedModels } from "@/lib/db/models";
import { getSetting } from "@/lib/db/settings";
import { getWorkspace } from "@/lib/db/workspaces";

export const dynamic = "force-dynamic";

export default async function NewChatPage({
  searchParams,
}: {
  searchParams: Promise<{ workspace?: string }>;
}) {
  await requirePageSession();

  const { workspace: workspaceId } = await searchParams;
  const [defaultModel, cachedModels, initialWorkspace] = await Promise.all([
    getSetting("defaultModel"),
    listCachedModels(),
    workspaceId ? getWorkspace(workspaceId) : null,
  ]);

  if (workspaceId && !initialWorkspace) notFound();

  return (
    <ChatPanel
      key={`new-${initialWorkspace?.id ?? "all"}`}
      defaultModel={defaultModel}
      initialModels={cachedModels}
      initialWorkspace={initialWorkspace}
    />
  );
}
