// A project's page: its main conversation, under the main agent's name. The
// frame holds the project's name and Edit; Delete is in its row's menu, a
// press further from the title.

import type { QuarkClient } from "@matter/sdk/window";
import { useLive, useRead } from "@matter/sdk/window";
import { AgentConversation, useInHand, WindowActions } from "@matter/ui";
import { useMemo, useState } from "react";
import type { Conversation, Project } from "../src/model.js";
import { projectGroups } from "../src/rail.js";
import { type LiveState, projectsService } from "../src/service.js";
import { agentOf } from "./AgentMark.js";
import { DeleteAsk } from "./asks.js";
import { folderBase } from "./dialogs.js";
import { useProjectMenu } from "./menus.js";
import { ConversationNotices, Unopened } from "./parts.js";

export function ProjectPage({
  project,
  main,
  live,
  client,
  edit,
}: {
  project: Project;
  /** Its main conversation. */
  main: Conversation;
  live: LiveState;
  client: QuarkClient;
  /** Opens the form that edits a project. */
  edit(project: string): void;
}) {
  const hand = useInHand();
  const actions = useMemo(
    () => [{ label: "Edit project", icon: "pencil", onSelect: () => edit(project.id) }] as const,
    [edit, project.id],
  );
  return (
    <section className="projects-page" aria-label={project.name}>
      {hand ? (
        <ProjectActs project={project} main={main} live={live} edit={edit} />
      ) : (
        <WindowActions actions={actions} />
      )}
      <ProjectConversation project={project} main={main} live={live} client={client} />
    </section>
  );
}

/** The page's "…" in the hand: what the project's row offers by a hold. */
function ProjectActs({
  project,
  main,
  live,
  edit,
}: {
  project: Project;
  main: Conversation;
  live: LiveState;
  edit(project: string): void;
}) {
  const store = useLive(projectsService.state);
  const [deleting, setDeleting] = useState(false);
  const group = projectGroups(store).find((each) => each.section === project.section);
  const menu = useProjectMenu({
    project,
    main,
    sections: store.sections,
    siblings: group?.projects.map((each) => each.id) ?? [],
    edit,
    remove: () => setDeleting(true),
    byDialog: true,
  });
  return (
    <>
      <WindowActions more={menu.groups} />
      {menu.below}
      <DeleteAsk
        store={store}
        live={live}
        deleting={deleting ? project.id : undefined}
        close={() => setDeleting(false)}
      />
    </>
  );
}

/** A project's main conversation, as its page and a pane where it is held
 * draw it. */
export function ProjectConversation({
  project,
  main,
  live,
  client,
}: {
  project: Project;
  main: Conversation;
  live: LiveState;
  client: QuarkClient;
}) {
  // Matter draws only an agent its quark has open: the main agent opens as
  // its conversation is first shown, not as Projects starts.
  const opened = useRead(projectsService.openConversation, { conversation: main.id });
  return (
    <div className="projects-conversation">
      <AgentConversation
        agent={agentOf(main.key, main, main.name)}
        onOpenLink={(url) => client.openExternal(url)}
        empty={
          <p className="projects-empty">
            {main.name} works in {folderBase(project.folder) || project.folder}, with this project's
            instructions and files.
          </p>
        }
        notices={
          <>
            <Unopened opened={opened} agent={live.agents[main.key]} />
            <ConversationNotices conversation={main} live={live} reopened={opened.again} />
          </>
        }
      />
    </div>
  );
}
