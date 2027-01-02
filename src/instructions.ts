import type { AgentDescriptor } from "@matter/sdk";
import { gluonLines } from "@matter/sdk";
import { Palette } from "@matter/sdk/backend";
import { views } from "../ui/views.js";
import { addressOf, type Conversation, fitted, type Project, speakerQuoted } from "./model.js";

type Of = Pick<Project, "id" | "name" | "folder" | "instructions" | "items" | "gluons">;
/** A conversation's agent, as its instructions name it. */
type Talker = Pick<Conversation, "id" | "project" | "name" | "kind">;

/** The most file and link lines an agent's instructions hold, and the most
 * characters each of their two lists (files and links, gluons) takes. */
const POINTER_LINES = 10;
const POINTER_CHARS = 16_000;
const more = (count: number) => `…and ${count} more: matter_projects_read_project lists them.`;

/** What the project points its agents to, as many as fit, the rest named as
 * more: its files and links a line each, title and address; then its gluons
 * in Matter's lines. The one place pointer lines are written. */
export function pointerLines({ items, gluons }: Pick<Of, "items" | "gluons">): string {
  const lines: string[] = [];
  let chars = 0;
  for (const item of items) {
    const line = `- ${item.title ? `${speakerQuoted(item.title)}: ` : ""}${addressOf(item)}`;
    if (lines.length === POINTER_LINES || chars + line.length > POINTER_CHARS) break;
    lines.push(line);
    chars += line.length + 1;
  }
  const files = lines.length
    ? [
        "The project's files and links:",
        ...lines,
        ...(items.length > lines.length ? [more(items.length - lines.length)] : []),
      ].join("\n")
    : "";
  let shown = gluons.length;
  while (shown && gluonLines(gluons.slice(0, shown)).length > POINTER_CHARS) shown--;
  const held = [
    ...(shown ? [gluonLines(gluons.slice(0, shown))] : []),
    ...(gluons.length > shown ? [more(gluons.length - shown)] : []),
  ].join("\n");
  return [files, held].filter(Boolean).join("\n\n");
}

/** The project as its agents start from it. */
const head = (project: Of) =>
  [
    `Project ${speakerQuoted(project.name)} (${project.id}). Folder: ${project.folder}.`,
    project.instructions,
    pointerLines(project),
  ]
    .filter(Boolean)
    .join("\n\n");

/** That its own project's messages aren't another's, whatever signs them: an
 * engine's name, the main agent's, or the name that was the main agent's. Another
 * project's agent may sign the same, its message saying so. */
const YOURSELF =
  "What this project's other conversations write, under any name, is you at work there.";

/** What a conversation's agent is told: the main agent, as the person named
 * it, in its main conversation or in a chat, either of which others may write to.
 * What its tools do, their descriptions say. */
function conversationInstructions(project: Of, mainName: string, talker: Talker): string {
  const main = talker.kind === "main";
  const who = main
    ? `You are ${speakerQuoted(mainName)}, this project's main agent`
    : `You are ${speakerQuoted(mainName)}, this project's main agent, in a chat the person started beside your main conversation`;
  return `${head(project)}\n\n${who}: talk with the person here. Other agents and quarks may write to you too, each message saying whose it is: one from a project's agent ends with where to answer it, with matter_projects_message; others read your answer here. To the person, name a chat or project by its title, never by its ID. ${YOURSELF}`;
}

/** The most an agent's place holds, as Matter's descriptor takes it. */
const PLACE_CHARS = 120;

export function placeOf(project: string, within?: string): string {
  const whole = within === undefined ? project : `${project} › ${within}`;
  return fitted(whole, PLACE_CHARS);
}

/** A conversation's agent: every agent of a project is its main agent at
 * work, as it's told, in its main conversation or in a chat; `name` is the one
 * it signs with (`agentName`). Engine and choices count only where it is new. */
export const conversationDescriptor = (
  project: Of,
  mainName: string,
  talker: Talker & Pick<Conversation, "engine">,
  name: string,
): AgentDescriptor => ({
  name,
  engine: talker.engine,
  folder: project.folder,
  instructions: conversationInstructions(project, mainName, talker),
  place: talker.kind === "main" ? placeOf(project.name) : placeOf(project.name, talker.name),
  opens: Palette.open(
    views.projects,
    talker.kind === "main" ? { project: talker.project } : { chat: talker.id },
  ),
});
