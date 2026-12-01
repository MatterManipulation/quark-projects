// A chat: another conversation of the person's in the project, its main agent at work in it.

import type { QuarkClient } from "@matter/sdk/window";
import { useCall, useRead } from "@matter/sdk/window";
import { AgentConversation, ConfirmModal, ProblemNotice, WindowActions } from "@matter/ui";
import { useMemo, useState } from "react";
import { agentName, type Chat, type Conversation, chatGoes } from "../src/model.js";
import { type LiveState, projectsService } from "../src/service.js";
import { atWork } from "../src/states.js";
import { agentOf } from "./AgentMark.js";
import { useInTurn } from "./inTurn.js";
import { ConversationNotices, GoesLines, Title, Unopened } from "./parts.js";

export function ChatPage({
  main,
  chat,
  live,
  client,
}: {
  /** The project's main conversation: its agent is the one at work here. */
  main: Conversation;
  chat: Chat;
  live: LiveState;
  client: QuarkClient;
}) {
  const [deleting, setDeleting] = useState(false);
  const remove = useCall(projectsService.deleteChat);
  const goes = chatGoes(chat, atWork([chat], live.agents).length > 0);
  const rename = useCall(projectsService.renameChat);
  // A name kept while the last is saving waits its turn.
  const renaming = useInTurn(rename);
  // Matter draws only an agent its quark has open: a fork's chat opens as
  // it's first shown, and again once Projects is back from a restart.
  const opened = useRead(projectsService.openConversation, { conversation: chat.id });
  const actions = useMemo(
    () => [{ label: "Delete chat", icon: "delete", onSelect: () => setDeleting(true) }] as const,
    [],
  );
  return (
    <section className="projects-page" aria-label={chat.name}>
      <WindowActions actions={actions} />
      <header className="projects-pane-head">
        <Title
          label="Rename chat"
          name={chat.name}
          field="Chat title"
          rename={(title) => renaming.run({ chat: chat.id, title })}
          problem={renaming.problem}
        />
      </header>
      <div className="projects-conversation">
        <AgentConversation
          agent={agentOf(
            chat.key,
            main,
            agentName(main.name, "chat", live.agents[chat.key]?.status?.engine ?? chat.engine),
          )}
          onOpenLink={(url) => client.openExternal(url)}
          notices={
            <>
              <Unopened opened={opened} agent={live.agents[chat.key]} />
              <ConversationNotices conversation={chat} live={live} reopened={opened.again} />
            </>
          }
        />
      </div>
      {remove.problem && <ProblemNotice problem={remove.problem} />}
      {deleting && (
        <ConfirmModal
          title={goes.title}
          body={<GoesLines rows={goes.rows} />}
          destructive
          confirmLabel="Delete"
          confirmDisabled={remove.busy}
          // Once it's gone, the window goes to the project's main conversation.
          onConfirm={async () => {
            await remove.run({ chat: chat.id });
            setDeleting(false);
          }}
          onCancel={() => setDeleting(false)}
        />
      )}
    </section>
  );
}
