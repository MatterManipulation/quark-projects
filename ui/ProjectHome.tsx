// A project's own page, in the hand: its chats first, then what its agents
// are pointed to, its instructions and folder behind the page's "…". At the
// desk the sidebar has the chats and the panel beside the page the rest
// (`ProjectPanel`).
import { problemOf } from "@matter/sdk";
import type { QuarkClient } from "@matter/sdk/window";
import { useLive, useNavigate } from "@matter/sdk/window";
import { ProblemNotice, useSidebar, WindowActions, WindowDock } from "@matter/ui";
import { useState } from "react";
import type { Chat, Project } from "../src/model.js";
import { projectsService } from "../src/service.js";
import { conversationGlance } from "../src/states.js";
import { Line } from "./Line.js";
import { LookedContext, useLooked } from "./looked.js";
import { useNewChat } from "./newChat.js";
import { isShown, Rail, useRailActs } from "./ProjectGroup.js";
import { ProjectItems } from "./ProjectItems.js";
import { Gluons, InstructionsSheet } from "./ProjectPanel.js";
import type { Shown } from "./ProjectsWindow.js";
import { copyPath, type ProblemWords } from "./parts.js";
import type { views } from "./views.js";

export function ProjectHome({
  project,
  shown,
  client,
  write,
}: {
  project: Project;
  shown: Shown;
  client: QuarkClient;
  /** Opens the instructions to be written. */
  write(): void;
}) {
  const store = useLive(projectsService.state);
  const live = useLive(projectsService.live);
  const { picked } = useSidebar();
  const navigate = useNavigate<typeof views>();
  const show = (place: Shown) => {
    picked();
    navigate("projects", place);
  };
  const conversations = store.conversations.filter((each) => each.project === project.id);
  const main = conversations.find((each) => each.id === project.conversation);
  const chats = conversations.filter((each): each is Chat => each.kind === "chat");
  const { problems, ...acts } = useRailActs({ chats, live, shown, show });
  const newChat = useNewChat(show);
  const [unfolded, setUnfolded] = useState(false);
  const [reading, setReading] = useState(false);
  const looked = useLooked(live.agents);
  const [uncopied, setUncopied] = useState<ProblemWords>();
  const copy = () =>
    void copyPath(project.folder).then(
      () => setUncopied(undefined),
      (error: unknown) => setUncopied(problemOf(error)),
    );
  const problem = newChat.problem ?? uncopied;
  return (
    <div className="projects-panel">
      <WindowActions
        more={[
          [
            {
              label: "Instructions…",
              icon: "read",
              // With none yet there is nothing to read first.
              onSelect: () => (project.instructions ? setReading(true) : write()),
            },
            { label: "Copy folder path", icon: "copy", detail: project.folder, onSelect: copy },
          ],
        ]}
      />
      {problem && <ProblemNotice className="projects-sidebar-problem" problem={problem} />}
      <section aria-label="Chats">
        {main && (
          <Line
            title={<span className="projects-row-title">{main.name}</span>}
            glance={conversationGlance(main, live.agents[main.key], looked[main.key])}
            at={live.agents[main.key]?.answer?.at}
            now={acts.now}
            current={isShown(shown, { project: project.id })}
            onClick={() => show({ project: project.id })}
          />
        )}
        <LookedContext value={looked}>
          <Rail
            name={project.name}
            chats={chats}
            acts={acts}
            unfolded={unfolded}
            toggle={() => setUnfolded(!unfolded)}
          />
        </LookedContext>
        {problems}
      </section>
      <ProjectItems project={project} client={client} />
      <Gluons project={project} />
      <WindowDock
        label="Project"
        lead={{
          label: "New chat",
          busy: newChat.busy,
          onSelect: () => newChat.start(project.id, "head"),
        }}
      />
      {reading && (
        <InstructionsSheet
          project={project}
          client={client}
          close={() => setReading(false)}
          write={write}
        />
      )}
    </div>
  );
}
