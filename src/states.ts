import {
  AGENT_STANDING_WORDS,
  AGENT_STANDS_ON_PERSON,
  type AgentFailureCause,
  type AgentStanding,
} from "@matter/sdk";
import type { AgentStatus } from "./journals.js";
import type { Conversation, Project } from "./model.js";
import type { AgentLive } from "./service.js";

/** It can't go on as it is: Matter couldn't open it again, its journal can't
 * be written, its engine failed, or its latest message never reached a turn. */
const broken = (status: AgentStatus): boolean =>
  !!(status.failure || status.refused || status.journalProblem || status.standing === "failed");
/** It can't go on as it is: Projects couldn't do what it had to with it, or its status says so. */
const cantGoOn = (agent: AgentLive | undefined): boolean =>
  !!agent?.problem || (!!agent?.status && broken(agent.status));

type Agents = Record<string, AgentLive>;
/** How a conversation's agent stands, as its row shows: Matter's word for it
 * (`AgentStatus.standing`), `paused` where what reached it waits for the
 * person's Continue, or at rest. */
export type Standing = AgentStanding | "paused" | "idle";
/** Each standing in a word: Matter's, and Projects' own for a pause. */
export const STANDING_WORDS: Readonly<Record<Exclude<Standing, "idle">, string>> = {
  ...AGENT_STANDING_WORDS,
  paused: "Paused",
};
/** Whether it waits on the person: Matter's three, and a pause. */
export const asksPerson = (standing: Standing): boolean =>
  standing === "paused" || (standing !== "idle" && AGENT_STANDS_ON_PERSON.has(standing));

type Standable = { readonly key: string; readonly paused: boolean };
/** It can't go on, then what Matter says waits on the person, then a pause,
 * then the rest of what Matter says; a turn under way it hasn't named yet
 * works. */
export function conversationStanding(
  conversation: Omit<Standable, "key">,
  agent: AgentLive | undefined,
): Standing {
  const status = agent?.status;
  if (cantGoOn(agent)) return "failed";
  const standing = status?.standing;
  if (standing !== undefined && AGENT_STANDS_ON_PERSON.has(standing)) return standing;
  if (conversation.paused) return "paused";
  if (standing !== undefined) return standing;
  if (status && !status.settled) return "working";
  // Its last turn failed (a limit reached, its service down): it can't go on
  // until the person does something, so it stands failed until a turn starts.
  if (status?.ended?.outcome === "failed") return "failed";
  return "idle";
}

/** What matters most first, as several together say it: a finish not yet
 * seen after every standing, at rest last. */
const RANK: Readonly<Record<Standing | "done", number>> = {
  failed: 0,
  approval: 1,
  input: 2,
  setup: 3,
  paused: 4,
  working: 5,
  connecting: 6,
  waiting: 7,
  plan: 8,
  done: 9,
  idle: 10,
};

/** How a project stands: what matters most among its conversations. */
export function projectStanding(conversations: readonly Standable[], agents: Agents): Standing {
  return conversations
    .map((each) => conversationStanding(each, agents[each.key]))
    .reduce<Standing>((best, each) => (RANK[each] < RANK[best] ? each : best), "idle");
}

/** Whether how a project stands needs the person: it failed, or it waits on them. */
export const needsYou = (standing: Standing): boolean =>
  standing === "failed" || asksPerson(standing);

/** A chat's agent is in a turn. */
export const chatWorking = (agent: AgentLive | undefined): boolean =>
  agent?.status?.settled === false;
/** The conversations at work: what deleting them stops. */
export const atWork = <C extends { readonly key: string }>(
  conversations: readonly C[],
  agents: Readonly<Record<string, AgentLive | undefined>>,
): C[] => conversations.filter((each) => chatWorking(agents[each.key]));
/** A chat may be archived only while its agent rests. */
export const archivable = (agent: AgentLive | undefined): boolean => !chatWorking(agent);

export function projectGlance(
  project: Pick<Project, "name">,
  main: Pick<Conversation, "key" | "name" | "paused">,
  conversations: readonly Pick<Conversation, "key" | "paused">[],
  agents: Agents,
): { title: string; status?: string; needsYou: boolean } {
  const standing = (each: Pick<Conversation, "key" | "paused">) =>
    conversationStanding(each, agents[each.key]);
  const others = conversations.filter(
    (each) => each.key !== main.key && asksPerson(standing(each)),
  ).length;
  const its = standing(main);
  const said = [
    ...(its !== "idle" && its !== "failed" ? [`${main.name}: ${STANDING_WORDS[its]}`] : []),
    ...(others ? [`${others} more ${others === 1 ? "chat needs" : "chats need"} you`] : []),
  ];
  return {
    title: project.name,
    ...(said.length ? { status: said.join(", ") } : {}),
    needsYou: asksPerson(its) || others > 0,
  };
}

/** A failed turn's cause in a few words, then the person's next step, as
 * Matter's own line for that cause says it; for every cause Matter names. */
const FAILED_WORDS = new Map<string, string>(
  Object.entries({
    usageLimit: "Limit reached · Choose another model, or try again later",
    rateLimited: "Busy right now · Try again shortly",
    overloaded: "Overloaded right now · Try again shortly",
    contextFull: "Too long to go on · Compact it to go on",
    signedOut: "Signed out · Sign in again, or pick another agent",
    modelUnreachable: "The model couldn't be reached · Choose another model",
    toolsRefused: "Tools refused · Choose another agent",
  } satisfies Record<AgentFailureCause, string>),
);
/** A failure that names no cause: the chat's own page says what happened. */
const DIDNT_FINISH = "Didn't finish · Open it to see why";

/** Why a conversation can't go on, as a person reads it: Projects' or
 * Matter's own words for what failed, with what to do where they say it. */
function failedWords(agent: AgentLive | undefined): string {
  const status = agent?.status;
  const problem = agent?.problem ?? status?.failure;
  if (problem)
    return problem.guidance ? `${problem.message} · ${problem.guidance}` : problem.message;
  if (status?.refused) return status.refused;
  if (status?.journalProblem) return status.journalProblem;
  if (cantGoOn(agent)) return DIDNT_FINISH;
  const cause = status?.ended?.cause;
  return (cause && FAILED_WORDS.get(cause)) || DIDNT_FINISH;
}

/** A pause, for an agent to act on. */
export const PAUSED_WORDS =
  "needs the person: paused. What was written to it waits for their Continue";
/** How a conversation stands, for an agent to act on: in the sidebar's words,
 * saying whether it waits on the person; none at rest, or while Projects
 * hasn't opened its agent this run. */
export function standsAs(
  conversation: Omit<Standable, "key">,
  agent: AgentLive | undefined,
): string | undefined {
  const standing = conversationStanding(conversation, agent);
  if (standing === "idle") return undefined;
  if (standing === "failed") return `needs the person: failed. ${failedWords(agent)}`;
  if (standing === "paused") return PAUSED_WORDS;
  if (standing === "waiting") return "waiting on its own subagents or tasks";
  const words = STANDING_WORDS[standing].toLowerCase();
  return asksPerson(standing) ? `needs the person: ${words}` : words;
}

/** What a row says at a glance: how its conversation stands, since when,
 * and a finish the person hasn't looked at. */
export type Glance =
  | { kind: "failed"; words: string }
  | { kind: Exclude<Standing, "failed" | "idle">; since?: number }
  | { kind: "done"; since: number }
  | { kind: "idle" };

/** When the person last looked at each conversation, by its key, as one
 * window knows it: a finish after it is one they haven't seen. */
export type Looked = Readonly<Record<string, number>>;

const sinceOf = (status: AgentStatus | undefined) =>
  status?.since === undefined ? {} : { since: status.since };

export function conversationGlance(
  conversation: Omit<Standable, "key">,
  agent: AgentLive | undefined,
  looked: number | undefined,
): Glance {
  const status = agent?.status;
  const standing = conversationStanding(conversation, agent);
  if (standing === "failed") return { kind: "failed", words: failedWords(agent) };
  if (standing === "paused") return { kind: "paused" };
  if (standing !== "idle") return { kind: standing, ...sinceOf(status) };
  const since = status?.since;
  return status?.ended?.outcome === "completed" &&
    since !== undefined &&
    looked !== undefined &&
    since > looked
    ? { kind: "done", since }
    : { kind: "idle" };
}

/** What several conversations say together: the one that matters most, and
 * of those alike, the one that has stood so longest. */
export function glanceOf(glances: readonly Glance[]): Glance {
  const at = (glance: Glance) => ("since" in glance ? (glance.since ?? Infinity) : Infinity);
  return glances.reduce<Glance>(
    (best, each) =>
      RANK[each.kind] < RANK[best.kind] ||
      (RANK[each.kind] === RANK[best.kind] && at(each) < at(best))
        ? each
        : best,
    { kind: "idle" },
  );
}

/** `looked` after what one window knows now. A conversation it hasn't heard
 * of yet counts as looked at as it stands then: at rest, up to its last
 * finish; at work, from now, so the finish to come is one to see. The one on
 * screen is looked at up to whatever it says. Unchanged, it is `looked` itself. */
export function lookedNext(
  looked: Looked,
  agents: Agents,
  shown: string | undefined,
  now: number,
): Looked {
  let next: Record<string, number> | undefined;
  const set = (key: string, at: number) => {
    next ??= { ...looked };
    next[key] = at;
  };
  for (const [key, agent] of Object.entries(agents)) {
    const status = agent.status;
    if (!status || key in looked) continue;
    set(key, status.settled ? (status.since ?? now) : now);
  }
  const on = shown === undefined ? undefined : agents[shown]?.status?.since;
  const before = shown === undefined ? undefined : (next ?? looked)[shown];
  if (shown !== undefined && on !== undefined && (before === undefined || on > before))
    set(shown, on);
  return next ?? looked;
}
