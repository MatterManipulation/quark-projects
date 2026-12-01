import { startQuark } from "@matter/testing";
import * as Effect from "effect/Effect";
import definition from "../src/index.js";
import { answerAt, type ConversationRef, type Store as Stored } from "../src/model.js";
import { type AgentLive, projectsService } from "../src/service.js";
import { scriptedAgents } from "./scripted-agents.js";

/** Projects running over scripted agents, with no project yet. */
export const run = Effect.fn(function* (person: Parameters<typeof startQuark>[1] = {}) {
  const agents = yield* scriptedAgents();
  const quark = yield* startQuark(definition, { ...person, provide: agents.layer });
  const store = quark.read(projectsService.state);
  const live = quark.read(projectsService.live);
  return {
    agents,
    quark,
    store,
    live,
    /** The store as the window reads it, once `holds` is true of it. */
    kept: (holds: (store: Stored) => boolean) => quark.until(projectsService.state, holds),
    /** A new chat in `project`, as the person starts one, and its agent as it calls. */
    chat: (project: string, name?: string) =>
      Effect.gen(function* () {
        const chat = yield* quark.call(projectsService.startChat, { project });
        if (name) yield* quark.call(projectsService.renameChat, { chat: chat.id, title: name });
        return {
          chat: name ? { ...chat, name, titled: true } : chat,
          asChat: quark.ownAgent(chat.key),
        };
      }),
    /** What the window sees of the agent under `key`, once `holds` is true of it. */
    seen: (key: string, holds: (agent: AgentLive | undefined) => boolean) =>
      Effect.map(
        quark.until(projectsService.live, ({ agents }) => holds(agents[key])),
        ({ agents }) => agents[key],
      ),
  };
});

/** Projects with one project, Apartment, whose main agent is Reader, on Claude. */
export const setup = Effect.fn(function* (person: Parameters<typeof startQuark>[1] = {}) {
  const running = yield* run(person);
  const project = yield* running.quark.call(projectsService.createProject, {
    name: "Apartment",
    mainName: "Reader",
    folder: running.quark.dataDir,
    engine: "claude",
    instructions: "Keep costs under 2000.",
  });
  const main = (yield* running.store).conversations.find(
    (each) => each.id === project.conversation,
  );
  if (!main) throw new Error("The project has no main conversation");
  return { ...running, project, main, asMain: running.quark.ownAgent(main.key) };
});

/** `text` as one of Projects' agents writing `at` sends it and its agent
 * reads it: the words, then where to answer. Matter names the writer. */
export const from = (at: ConversationRef, text: string) => `${text}\n\n${answerAt(at)}`;
