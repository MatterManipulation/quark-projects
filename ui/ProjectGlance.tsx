// A project where another quark or a conversation holds it. Beside a
// conversation (a pane) it is the project in use: its main conversation.
// Framed, Matter's head names it and opens it, so the preview adds only its
// main agent's latest answer, and nothing before there is one. Unframed, in
// a quark's own box, it names the agent the answer is from.
import type { GluonProps } from "@matter/sdk/window";
import { useLive } from "@matter/sdk/window";
import { ListState } from "@matter/ui";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { projectsService } from "../src/service.js";
import { ProjectConversation } from "./ProjectPage.js";
import type { views } from "./views.js";

export function ProjectGlance({ id, place, framed, client }: GluonProps<typeof views>) {
  const store = useLive(projectsService.state);
  const live = useLive(projectsService.live);
  if (!live.ready) return <ListState tone="loading">Starting…</ListState>;
  const project = store.projects.find((each) => each.id === id);
  const main = project && store.conversations.find((each) => each.id === project.conversation);
  // Matter's head says it's gone.
  if (!project || !main) return null;
  if (place === "pane")
    return (
      <div className="projects-page">
        <ProjectConversation project={project} main={main} live={live} client={client} />
      </div>
    );
  const answer = live.agents[main.key]?.answer?.text;
  if (!answer)
    return framed ? null : (
      <p className="projects-quiet">
        {/* Its answer is read as its conversation opens, not as Projects starts. */}
        {live.agents[main.key]?.status
          ? `${main.name} hasn't answered yet.`
          : `${main.name}'s latest answer shows once you open the project.`}
      </p>
    );
  return (
    <figure className="projects-glance-answer">
      {!framed && <figcaption className="projects-glance-caption">{main.name}</figcaption>}
      {/* Markdown, as its window draws it; raw HTML in it stays text. */}
      <blockquote>
        <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]}>{answer}</ReactMarkdown>
      </blockquote>
    </figure>
  );
}
