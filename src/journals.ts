// Reads what Projects needs from an agent's journal, Matter's record of its
// conversation: how its latest turn ended, what was said for the search
// index and for agents reading it, and the person's latest message.
import {
  AgentEngine,
  type AgentEntry,
  type AgentJournal,
  agentStandingOf,
  agentStandingSchema,
} from "@matter/sdk";
import * as Schema from "effect/Schema";
import { problemSchema } from "./problem.js";

type Reply = Extract<AgentEntry, { kind: "reply" }>;
type Message = Extract<AgentEntry, { kind: "message" }>;

/** The agent's own replies in `turn`, not its subagents'. */
const repliesOf = (entries: readonly AgentEntry[], turn: string): Reply[] =>
  entries.filter(
    (entry): entry is Reply => entry.kind === "reply" && entry.turn === turn && !entry.parent,
  );

/** Its final words in `turn`: what the engine marked as the answer, else its last reply. */
function finalWords(entries: readonly AgentEntry[], turn: string): string {
  const replies = repliesOf(entries, turn);
  const marked = replies.filter((reply) => reply.final);
  return (marked.length ? marked : replies.slice(-1)).map((reply) => reply.text).join("\n\n");
}

/** The agent's latest answer, and when: the final words of the latest turn
 * that ended with any, so a turn stopped before a word takes nothing away. */
export function lastAnswer(
  entries: readonly AgentEntry[],
): { text: string; at: number } | undefined {
  const turns = entries.filter(
    (entry): entry is Extract<AgentEntry, { kind: "turn" }> => entry.kind === "turn",
  );
  for (const turn of turns.reverse()) {
    const text = finalWords(entries, turn.id);
    if (text.trim()) return { text, at: turn.at };
  }
  return undefined;
}

/** Who said a line: the person (`undefined`), or a name. */
export interface Line {
  entry: string;
  kind: "message" | "reply";
  /** The turn a reply ended in, or a message went into. */
  turn: string | null;
  at: number;
  author: string | undefined;
  text: string;
}

/** Who wrote a message, as a line names them: the person by no name. */
function authorOf(message: Message): string | undefined {
  switch (message.from.kind) {
    case "person":
      return undefined;
    case "agent":
      return message.from.name;
    case "quark":
      // What a quark passed on is its writer's, in Matter's words.
      return message.writer ?? message.quark?.title ?? "Projects";
    case "matter":
      return "Matter";
    default:
      return message.from satisfies never;
  }
}

/** The turn a message went into, once it went. */
const turnOf = (message: Message): string | undefined =>
  "turn" in message.delivery ? message.delivery.turn : undefined;

/** What was said in `turn`, for the search index: the messages it took and
 * the agent's own replies, under `name`. */
export function turnLines(entries: readonly AgentEntry[], turn: string, name: string): Line[] {
  return entries.flatMap((entry) => {
    const line = lineOf(entry, name);
    return line?.turn === turn ? [line] : [];
  });
}

/** Every ended turn's lines, in the order the turns ended. */
export function journalLines(entries: readonly AgentEntry[], name: string): Line[] {
  const ended: string[] = [];
  const lines = new Map<string, Line[]>();
  for (const entry of entries) {
    if (entry.kind === "turn") ended.push(entry.id);
    const line = lineOf(entry, name);
    if (!line?.turn) continue;
    const said = lines.get(line.turn);
    if (said) said.push(line);
    else lines.set(line.turn, [line]);
  }
  return ended.flatMap((turn) => lines.get(turn) ?? []);
}

/** What `entry` said for the search index, in the turn it belongs to, if any. */
function lineOf(entry: AgentEntry, name: string): Line | undefined {
  if (entry.kind === "message" && entry.text.trim()) {
    const turn = turnOf(entry);
    if (!turn) return undefined;
    return {
      entry: entry.id,
      kind: "message",
      turn,
      at: entry.at,
      author: authorOf(entry),
      text: entry.text,
    };
  }
  if (entry.kind === "reply" && !entry.parent && entry.text.trim())
    return {
      entry: entry.id,
      kind: "reply",
      turn: entry.turn,
      at: entry.at,
      author: name,
      text: entry.text,
    };
  return undefined;
}

/** The turns that ended among `entries`, in order. */
export const endedTurns = (entries: readonly AgentEntry[]): string[] =>
  entries.flatMap((entry) => (entry.kind === "turn" ? [entry.id] : []));

/** The conversation as an agent reads it, oldest first: messages that went
 * or wait, and the agent's own replies, each with who said it. */
export function transcript(
  entries: readonly AgentEntry[],
  name: string,
): { at: number; from: string | undefined; text: string }[] {
  return entries.flatMap((entry) => {
    if (
      entry.kind === "message" &&
      entry.delivery.state !== "dropped" &&
      entry.delivery.state !== "returning"
    )
      return [{ at: entry.at, from: authorOf(entry), text: entry.text }];
    if (entry.kind === "reply" && !entry.parent)
      return [{ at: entry.at, from: name, text: entry.text }];
    return [];
  });
}

/** As much of a conversation as one read answers, in characters. */
export const READ_CHARS = 12_000;

/** The lines before `before` (all, by default), newest last: as many whole
 * lines as `READ_CHARS` holds, and always one, so a longer line comes alone.
 * `before` says where the lines before these end, when there are. */
export function readPage<Line extends { text: string }>(
  lines: readonly Line[],
  before = lines.length,
): { lines: Line[]; before?: number } {
  const end = Math.min(before, lines.length);
  let start = end;
  let chars = 0;
  for (; start > 0; start--) {
    const size = lines[start - 1]?.text.length ?? 0;
    if (start < end && chars + size > READ_CHARS) break;
    chars += size;
  }
  return { lines: lines.slice(start, end), ...(start > 0 ? { before: start } : {}) };
}

/** When the person last wrote, by their own hand: a schedule's run is not them. */
export function personWrote(entries: readonly AgentEntry[]): number | undefined {
  return entries.findLast(
    (entry): entry is Message =>
      entry.kind === "message" && entry.from.kind === "person" && !entry.schedule,
  )?.at;
}

/** Where an agent stands, as the window shows it and Projects decides by. */
export const agentStatusSchema = Schema.Struct({
  /** The engine it runs on now. */
  engine: AgentEngine,
  /** How it stands, as Matter says it (`agentStandingOf`); none at rest. */
  standing: Schema.optionalKey(agentStandingSchema),
  settled: Schema.Boolean,
  journalProblem: Schema.optionalKey(Schema.String),
  /** Matter couldn't open it again after its agents restarted: its journal stays. */
  failure: Schema.optionalKey(problemSchema),
  /** Its latest message never reached a turn, and why. */
  refused: Schema.optionalKey(Schema.String),
  /** Since when it stands as it does: its turn started, it last did
   * something before asking (the journal says nothing at the ask itself),
   * or its last turn ended (it rests, or waits on its own work since). */
  since: Schema.optionalKey(Schema.Finite),
  /** How its last turn ended, while it rests: a failure by its cause, as
   * the engine named it. */
  ended: Schema.optionalKey(
    Schema.Struct({
      outcome: Schema.Literals(["completed", "cancelled", "failed", "interrupted"]),
      /** Matter's name for it (`AgentFailureCause`), kept as said: a cause
       * this Projects doesn't know reads as a failure all the same. */
      cause: Schema.optionalKey(Schema.String),
    }),
  ),
});
export type AgentStatus = typeof agentStatusSchema.Type;

type Ended = Extract<AgentEntry, { kind: "turn" }>;

/** Since when an agent stands as it does, and how its last turn ended while it rests. */
function standingSince(
  state: AgentJournal["state"],
  entries: readonly AgentEntry[],
): Pick<AgentStatus, "since" | "ended"> {
  const last = entries.findLast((entry): entry is Ended => entry.kind === "turn");
  if (state.settled) {
    if (!last) return {};
    const cause = last.outcome === "failed" ? last.cause?.kind : undefined;
    return {
      since: last.at,
      ended: { outcome: last.outcome, ...(cause ? { cause } : {}) },
    };
  }
  const start = entries.findLastIndex((entry) => entry.kind === "start");
  const end = entries.findLastIndex((entry) => entry.kind === "turn");
  const since = state.waiting.length > 0 ? entries.at(-1)?.at : entries[Math.max(start, end)]?.at;
  return since === undefined ? {} : { since };
}

export function statusOf({ state, entries, failure }: AgentJournal): AgentStatus {
  const latest = entries.findLast(
    (entry): entry is Message | Extract<AgentEntry, { kind: "turn" }> =>
      entry.kind === "message" || entry.kind === "turn",
  );
  const refused =
    latest?.kind === "message" && latest.delivery.state === "rejected"
      ? (latest.delivery.reason ?? "It wasn't given its message.")
      : undefined;
  const standing = agentStandingOf(state);
  return {
    engine: state.engine,
    ...(standing ? { standing } : {}),
    settled: state.settled,
    ...(state.journalProblem ? { journalProblem: state.journalProblem } : {}),
    ...(failure ? { failure } : {}),
    ...(refused ? { refused } : {}),
    ...standingSince(state, entries),
  };
}
