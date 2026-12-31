// Defines Projects' schemas, limits and stable identities.
import {
  AGENT_MESSAGE_MAX,
  AgentEngine,
  agentEngineName,
  agentKeySchema,
  type CallAgent,
  CONTEXT_LIMITS,
  gluonKey,
  gluonRefSchema,
} from "@matter/sdk";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { MessageInvalid } from "../public/errors.js";
import { GLUONS_PER_PROJECT, ITEMS_PER_PROJECT } from "../public/limits.js";

export { GLUONS_PER_PROJECT, ITEMS_PER_PROJECT } from "../public/limits.js";
/** The most files and links added together: one more than a project holds, so
 * whoever adds too many keeps what fits and hears why the rest isn't. */
export const ITEMS_AT_ONCE = ITEMS_PER_PROJECT + 1;

export { gluonRefSchema };

/** A project's name is its title as a gluon: no control characters, as Matter takes one. */
const noControls = Schema.makeFilter((text: string) =>
  Array.from(text).every((character) => {
    const point = character.codePointAt(0) ?? 0;
    return point >= 32 && point !== 127;
  }),
);
/** The longest message's words, as Matter takes one for an agent. */
export const MESSAGE_CHARS = AGENT_MESSAGE_MAX;
/** How many messages may reach a conversation's agent that no person's
 * message started, before what arrives waits for the person's Continue. */
export const AUTOMATIC_TURNS = 100;

/** A short ID of this quark's own: lowercase letters and digits. */
export const idSchema = Schema.String.check(Schema.isPattern(/^[a-z0-9]{1,24}$/));
export const engineSchema = AgentEngine;

/** A name or title as kept: one line, trimmed, at most `max` characters. */
const lineSchema = (max: number) =>
  Schema.String.check(
    Schema.isTrimmed(),
    Schema.isMinLength(1),
    Schema.isMaxCodePoints(max),
    Schema.makeFilter((text) => !/[\r\n\u2028\u2029]/u.test(text) || "Keep it to one line"),
  );
/** `kept` as a caller gives it: at most `max` characters as sent, and not
 * empty unless `kept` may be, which a tool's schema says to whoever calls it;
 * trimmed as it is read; then held to `kept`'s rules. What the window's state
 * and the store hold is `kept` itself, which never transforms; what a person
 * types or an agent sends often ends in a space or a newline. */
export const given = <S extends Schema.Codec<string, string>>(
  kept: S,
  max: number,
  { empty = false, description }: { empty?: boolean; description?: string } = {},
) => {
  const text = Schema.String.check(Schema.isMaxCodePoints(max));
  const sent = empty ? text : text.check(Schema.isMinLength(1));
  // On what is sent: a tool's schema says that side alone.
  return (description === undefined ? sent : sent.annotate({ description })).pipe(
    Schema.decodeTo(Schema.Trim),
    Schema.decodeTo(kept),
  );
};

/** Names and titles, 64 characters, as Matter's agent names hold: the main
 * agent's name is every agent's of its project, and a title names where one works. */
export const NAME_CHARS = 64;
/** A project's name is its title as a gluon, so it is one as Matter takes it. */
export const projectNameSchema = lineSchema(NAME_CHARS).check(noControls);
/** The main agent's name, as the person names it. */
export const agentNameSchema = lineSchema(NAME_CHARS);
export const titleSchema = lineSchema(NAME_CHARS);
/** A section's name: the same in any case SQLite folds, ASCII's, is the same section. */
export const sectionNameSchema = lineSchema(NAME_CHARS);

export const INSTRUCTIONS_CHARS = 8_000;
export const instructionsSchema = Schema.String.check(
  Schema.isTrimmed(),
  Schema.isMaxCodePoints(INSTRUCTIONS_CHARS),
  Schema.makeFilter((text) => !/[\r\u2028\u2029]/u.test(text) || "Break lines with \\n alone"),
);

/** A file or link the project's agents are pointed to: its address, and
 * the title the person or an agent gave it. */
const itemTitle = lineSchema(CONTEXT_LIMITS.titleChars);
const itemOf = <T extends Schema.Codec<string, string>>(title: T) =>
  Schema.Union([
    Schema.Struct({
      kind: Schema.Literal("file"),
      path: Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxCodePoints(CONTEXT_LIMITS.pathChars),
      ),
      title: Schema.optionalKey(title),
    }),
    Schema.Struct({
      kind: Schema.Literal("link"),
      url: Schema.String.check(
        Schema.isMaxCodePoints(CONTEXT_LIMITS.urlChars),
        Schema.makeFilter((text) => {
          try {
            return /^https?:$/.test(new URL(text).protocol);
          } catch {
            return false;
          }
        }),
      ),
      title: Schema.optionalKey(title),
    }),
  ]);
export const itemSchema = itemOf(itemTitle);
/** An item as a caller gives it, its title trimmed as it is read. */
export const givenItemSchema = itemOf(given(itemTitle, CONTEXT_LIMITS.titleChars));
export type Item = typeof itemSchema.Type;
/** Where an item is: the one thing that tells two apart. */
export const addressOf = (item: Item): string => (item.kind === "file" ? item.path : item.url);
/** What a row calls an item: its title, else its file name or link address. */
export const titleOf = (item: Item): string =>
  item.title ?? (item.kind === "file" ? item.path.split(/[\\/]/).at(-1) || item.path : item.url);

/** The gluons a project holds, in the person's order, each once. */
export const gluonsSchema = Schema.Array(gluonRefSchema).check(
  Schema.isMaxLength(GLUONS_PER_PROJECT),
  Schema.makeFilter(
    (gluons) => new Set(gluons.map(gluonKey)).size === gluons.length || "Each gluon goes once",
  ),
);

export const projectSchema = Schema.Struct({
  id: idSchema,
  name: projectNameSchema,
  /** Where its agents work, as the person chose it: never substituted. */
  folder: Schema.String.check(Schema.isMinLength(1), Schema.isMaxCodePoints(4_096)),
  instructions: instructionsSchema,
  /** Its main conversation, fixed for the project's life. */
  conversation: idSchema,
  /** Its files and links, in the order added: pointers, never copies. */
  items: Schema.Array(itemSchema).check(Schema.isMaxLength(ITEMS_PER_PROJECT)),
  /** Live items of other quarks it holds, in the person's order: references, never copies. */
  gluons: gluonsSchema,
  /** The section it is in, at most one. Its agents aren't told it: `edit_project` alone names it. */
  section: Schema.NullOr(idSchema),
  /** Its place among all projects: a group's order is its projects sorted by
   * this. The person's: the store itself stays oldest first. */
  position: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
});
export type Project = typeof projectSchema.Type;

/** A named group of projects: it lives while a project is in it. */
export const sectionSchema = Schema.Struct({ id: idSchema, name: sectionNameSchema });
export type Section = typeof sectionSchema.Type;

/** A chat's title until its first message gives it one. */
export const UNTITLED = "New chat";

export const keptAsSchema = Schema.Literals(["pinned", "archived"]);
export type KeptAs = typeof keptAsSchema.Type;
const since = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const keptSchema = Schema.Struct({ as: keptAsSchema, at: since });
export type Kept = typeof keptSchema.Type;

export const railedSchema = Schema.Struct({
  kind: Schema.Literal("chat"),
  id: idSchema,
});
export type Railed = typeof railedSchema.Type;

const conversationFields = {
  id: idSchema,
  project: idSchema,
  /** Its agent's key, fixed for its life. */
  key: agentKeySchema,
  /** The main conversation's: the main agent's name, as the person names it. A chat's: its
   * title, which names where its agent works. */
  name: agentNameSchema,
  /** The engine its agent was made on. */
  engine: engineSchema,
  at: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  /** Automatic messages ran out: what reached its agent since waits for Continue. Queried. */
  paused: Schema.Boolean,
};
/** Where the person talks to an agent of a project: its main conversation,
 * one for the project's life, or a chat beside it, each with an agent of its own. */
export const conversationSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("main"), ...conversationFields }),
  Schema.Struct({
    kind: Schema.Literal("chat"),
    ...conversationFields,
    /** Its title came from its first message, or the person; until then it is `UNTITLED`. */
    titled: Schema.Boolean,
    kept: Schema.optionalKey(keptSchema),
  }),
]);
export type Conversation = typeof conversationSchema.Type;
export const chatSchema = conversationSchema.members[1];
export type Chat = Extract<Conversation, { kind: "chat" }>;

export const conversationRefSchema = Schema.Union([
  Schema.Struct({ project: idSchema }),
  Schema.Struct({ chat: idSchema }),
]);
export type ConversationRef = typeof conversationRefSchema.Type;

export const storeSchema = Schema.Struct({
  projects: Schema.Array(projectSchema),
  conversations: Schema.Array(conversationSchema),
  sections: Schema.Array(sectionSchema),
});
export type Store = typeof storeSchema.Type;

const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });
/** At most `units` of `text`'s UTF-16 units, as a limit counts them, from its
 * start: never part of a character as a person reads one, a flag or an accent. */
export function headOf(text: string, units: number): string {
  if (text.length <= units) return text;
  return text.slice(0, graphemes.segment(text).containing(units)?.index);
}
/** `text` as `units` hold it: whole, or cut with an ellipsis that counts toward them. */
export const fitted = (text: string, units: number): string =>
  text.length <= units ? text : `${headOf(text, units - 1)}…`;
/** The most a row of what goes holds: as much as a glance takes. */
const GOES_CHARS = 2_000;
/** A name on the person's card, in curly quotes, as a chat's title often
 * ends a sentence of its own; curly quotes inside it made straight, so none
 * closes it and names a second thing. */
const quoted = (name: string) => `“${name.replace(/[“”]/gu, '"')}”`;
/** `names` as a sentence lists them: "A", "A and B", "A, B and C". */
const listed = (names: readonly string[]) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

/** A fact the person decides by before something goes: a label and a value
 * that read on as one line ("Its files stay in" /work/flat), `warn` for work it stops. */
export interface GoesRow {
  label: string;
  value: string;
  warn?: true;
}
/** How the person is asked before something goes, in the window's dialog and
 * on Matter's card an agent's call raises: the act and the thing by its name,
 * then a row for each fact they decide by. Who asks is the card's own line. */
export interface Goes {
  title: string;
  rows: GoesRow[];
}
const stops = (value: string): GoesRow => ({
  label: "Stops",
  value: fitted(value, GOES_CHARS),
  warn: true,
});
/** A project's going: its files stay, and what of it is at work, `working`,
 * stops. Asked where several computers are listed, the title names the one
 * it goes on (`on`): two can hold a project of the same name and folder. */
export const projectGoes = (
  { name, folder }: { readonly name: string; readonly folder: string },
  working: readonly Pick<Conversation, "kind" | "name">[],
  on?: string,
): Goes => ({
  title: on ? `Delete project ${quoted(name)} on ${on}?` : `Delete project ${quoted(name)}?`,
  rows: [
    { label: "Its files stay in", value: folder },
    ...(working.length
      ? [
          stops(
            listed(
              working.map((each) =>
                each.kind === "main" ? "the main conversation" : quoted(each.name),
              ),
            ),
          ),
        ]
      : []),
  ],
});
/** A chat's going: what it is working on, if it is, stops. */
export const chatGoes = ({ name }: { readonly name: string }, working: boolean): Goes => ({
  title: `Delete chat ${quoted(name)}?`,
  rows: working ? [stops("what it's working on")] : [],
});

/** A chat's title from its first words: their first line, as much as a name
 * holds (`NAME_CHARS`; its row cuts it to its width, the whole on hover),
 * cut after a whole word, or within the first when it alone runs on. */
export function titleFrom(text: string): string | undefined {
  const line = text
    .split("\n")
    .map((each) => each.replace(/\s+/gu, " ").trim())
    .find(Boolean);
  if (!line) return undefined;
  if (line.length <= NAME_CHARS) return line;
  // A space right after the room still ends a whole word.
  const space = headOf(line, NAME_CHARS).lastIndexOf(" ");
  const kept = space < 0 ? headOf(line, NAME_CHARS - 1) : line.slice(0, space);
  return `${kept}…`;
}

export const agentName = (
  main: string,
  place: Conversation["kind"],
  engine: AgentEngine,
): string => (place === "main" ? main : agentEngineName(engine));

/** Who wrote a message Projects delivers. An agent, as Matter stamped the
 * call (`Call.agent`): passed on whole as the message's `from`, so Matter
 * names it to the person and the receiving model; one of Projects' own says
 * where it wrote (`at`), for the receiver to answer there. Or another quark
 * itself through the inbox, which Matter can't name as a writer. */
export type Writer =
  | { kind: "agent"; agent: CallAgent; at?: ConversationRef }
  | { kind: "quark"; title: string };

/** A name or title Projects didn't make, as Matter quotes one wherever an
 * agent reads it: on one line, at most 64 characters, its double quotes
 * turned to single ones and its square brackets to round ones, so nothing in
 * it closes the quote or makes a speaker. Matter's own rule (the kit's
 * `quoted`, `src/sdk/agent-stamp.ts`), which the kit doesn't export. */
export function speakerQuoted(text: string): string {
  const line = text
    .replace(/[\p{Cc}\p{Z}]+/gu, " ")
    .trim()
    .replaceAll('"', "'")
    .replaceAll("[", "(")
    .replaceAll("]", ")");
  const points = [...line];
  return `"${points.length > 64 ? `${points.slice(0, 63).join("")}…` : line}"`;
}

/** Where to answer a message one of Projects' agents wrote, by the ID the
 * message tool takes, and no name: Matter names the writer. */
export const answerAt = (at: ConversationRef) =>
  "chat" in at
    ? `To answer, write to chat ${at.chat}.`
    : `To answer, write to project ${at.project}'s main conversation.`;

/** The one line after a message's words, for its agent and the person to
 * read, saying only what Matter can't: where to answer one of Projects'
 * agents, or which quark wrote through the inbox. The one place it is worded. */
export function closing(writer: Writer): string | undefined {
  switch (writer.kind) {
    case "agent":
      return writer.at === undefined ? undefined : answerAt(writer.at);
    case "quark":
      return `From the ${speakerQuoted(writer.title)} quark.`;
    default:
      return writer satisfies never;
  }
}

/** `writer`'s words as their agent reads them: the words, then `closing`. */
export const signed = (writer: Writer, text: string) => {
  const line = closing(writer);
  return line === undefined ? text : `${text}\n\n${line}`;
};

/** How many characters a message's `text` is, as Matter counts them (`MESSAGE_CHARS`): code points. */
const charsOf = (text: string) => [...text].length;
/** `writer`'s words as one message, `signed`, refused unless they fit one so,
 * counted as Matter counts a message, so the room a refusal names is the one
 * the check used. */
export function said(writer: Writer, text: string): Result.Result<string, MessageInvalid> {
  const words = text.trim();
  if (!words) return Result.fail(new MessageInvalid({ room: 0 }));
  const room = MESSAGE_CHARS - charsOf(signed(writer, ""));
  return charsOf(words) > room
    ? Result.fail(new MessageInvalid({ room }))
    : Result.succeed(signed(writer, words));
}
