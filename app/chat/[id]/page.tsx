import { notFound } from "next/navigation";
import { ChatPanel } from "@/components/chat/chat-panel";
import { requirePageSession } from "@/lib/auth/server";
import { toUiMessagesAndMeta } from "@/lib/chat/hydrate";
import { getConversationWithMessages } from "@/lib/db/conversations";
import { listCachedModels } from "@/lib/db/models";
import { getSetting } from "@/lib/db/settings";

export const dynamic = "force-dynamic";

export default async function ConversationPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requirePageSession();

  const { id } = await params;

  const [data, defaultModel, cachedModels] = await Promise.all([
    getConversationWithMessages(id),
    getSetting("defaultModel"),
    listCachedModels(),
  ]);

  if (!data) {
    notFound();
  }

  const { uiMessages: initialMessages, metaById: initialMessageMeta } =
    toUiMessagesAndMeta(data.messages);

  return (
    <ChatPanel
      key={data.conversation.id}
      conversation={data.conversation}
      initialDraftText={data.conversation.draftText}
      initialMessages={initialMessages}
      initialMessageMeta={initialMessageMeta}
      defaultModel={defaultModel}
      initialModels={cachedModels}
    />
  );
}
