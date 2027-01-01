// A chat: another conversation of the person's in the project, its main agent at work in it.

import type { QuarkClient } from "@matter/sdk/window";
import { useCall, useRead } from "@matter/sdk/window";
import {
  AgentConversation,
  ConfirmModal,
  ProblemNotice,
  useInHand,
  useRename,
  WindowActions,
} from "@matter/ui";
import { useMemo, useState } from "react";
import { agentName, type Chat, type Conversation, chatGoes } from "../src/model.js";
import { type LiveState, projectsService } from "../src/service.js";
import { archivable, atWork } from "../src/states.js";
import { agentOf } from "./AgentMark.js";
import { NameDialog } from "./dialogs.js";
import { useInTurn } from "./inTurn.js";
import { chatGroups, renameEntries } from "./menus.js";
import { ConversationNotices, GoesLines, type ProblemWords, Title, Unopened } from "./parts.js";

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
  const renamed = (title: string) => renaming.run({ chat: chat.id, title });
  return (
    <section className="projects-page" aria-label={chat.name}>
      {useInHand() ? (
        // The page's head has its name, and its acts are its row's.
        <ChatActs
          chat={chat}
          live={live}
          rename={renamed}
          unnamed={renaming.problem}
          remove={() => setDeleting(true)}
        />
      ) : (
        <>
          <WindowActions actions={actions} />
          <header className="projects-pane-head">
            <Title
              label="Rename chat"
              name={chat.name}
              field="Chat title"
              rename={renamed}
              problem={renaming.problem}
            />
          </header>
        </>
      )}
      <div className="projects-conversation" data-chat={chat.id}>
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

/** The page's "…" in the hand: what the chat's row offers by a hold, and Delete. */
function ChatActs({
  chat,
  live,
  rename,
  unnamed,
  remove,
}: {
  chat: Chat;
  live: LiveState;
  rename(title: string): Promise<unknown>;
  /** Why its last new name wasn't kept. */
  unnamed: ProblemWords | undefined;
  remove(): void;
}) {
  const [asking, setAsking] = useState(false);
  const keep = useCall(projectsService.keep);
  const naming = useCall(projectsService.nameChat, { latest: true });
  const renaming = useRename({
    name: chat.name,
    label: "Chat title",
    rename,
    nameByAgent: () => naming.run({ chat: chat.id }),
  });
  const problem = unnamed ?? renaming.problem ?? keep.problem;
  return (
    <>
      <WindowActions
        more={chatGroups({
          renaming: renameEntries(renaming, "chat", () => setAsking(true)),
          kept: chat.kept,
          archive: chat.kept?.as !== "archived" && archivable(live.agents[chat.key]),
          keep: (as) => void keep.run({ item: { kind: "chat", id: chat.id }, as }),
          last: [{ label: "Delete chat…", icon: "delete", danger: true, onSelect: remove }],
        })}
      />
      {problem && <ProblemNotice className="projects-sidebar-problem" problem={problem} />}
      {asking && (
        <NameDialog
          title="Rename chat"
          field="Chat title"
          name={chat.name}
          confirm="Rename"
          close={() => setAsking(false)}
          submit={(title) => void rename(title)}
        />
      )}
    </>
  );
}
