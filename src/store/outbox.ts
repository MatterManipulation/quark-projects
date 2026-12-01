import type { CallAgent } from "@matter/sdk";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { ConversationNotFound, ProjectNotFound } from "../errors.js";
import { AUTOMATIC_TURNS } from "../model.js";
import type { Owner } from "./conversations.js";
import { done, type Kit } from "./kit.js";
import * as rows from "./rows.js";

const fail = Result.fail;

/** A message waiting to reach a conversation's agent, under the ID it keeps
 * however often it goes: its words as its agent reads them, and the agent
 * Matter stamped as writing them (`from`), passed on whole as it goes. */
export interface Waiting {
  id: string;
  text: string;
  from?: CallAgent;
}

/** What Matter says of every agent behind a call. */
const known = { id: Schema.String, access: Schema.Literals(["own", "decides", "asks"]) };
/** The writer as the outbox keeps it, JSON, read back whole after a restart. */
const writerSchema = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      ...known,
      kind: Schema.Literal("matter"),
      name: Schema.String,
    }),
    Schema.Struct({
      ...known,
      kind: Schema.Literal("quark"),
      quark: Schema.Struct({ id: Schema.String, title: Schema.String }),
      name: Schema.String,
    }),
    Schema.Struct({
      ...known,
      kind: Schema.Literal("outside"),
      session: Schema.String,
      name: Schema.optionalKey(Schema.String),
    }),
  ]) satisfies Schema.Codec<CallAgent>,
);
const writerOf = Schema.decodeUnknownSync(writerSchema, { onExcessProperty: "error" });
const writerText = Schema.encodeSync(writerSchema);

/** Spends one of the conversation's budget on `message`, or holds
 * it once the budget is spent: whether it is held. Inside its caller's
 * transaction, which has refused a chat whose agents go. */
export function enqueue(q: rows.Prepare, conversation: string, message: Waiting): boolean {
  q("UPDATE conversations SET archived=NULL WHERE id=?").run(conversation);
  const held = q("SELECT budget FROM conversations WHERE id=?").pluck().get(conversation) === 0;
  if (!held) q("UPDATE conversations SET budget=budget-1 WHERE id=?").run(conversation);
  q("INSERT INTO outbox(conversation,id,writer,text,held) VALUES(?,?,?,?,?)").run(
    conversation,
    message.id,
    message.from === undefined ? null : writerText(message.from),
    message.text,
    held ? 1 : 0,
  );
  return held;
}

/** What was held for the conversation goes. */
const release = (q: rows.Prepare, conversation: string) =>
  q("UPDATE outbox SET held=0 WHERE conversation=?").run(conversation);

// Queueing a message.

const queue =
  ({ prepare: q, write }: Kit) =>
  (conversation: string, message: Waiting) =>
    write(() => {
      const project = rows.conversation(q, conversation)?.project;
      if (!project) return fail(new ConversationNotFound({ id: conversation }));
      const held = enqueue(q, conversation, message);
      return done({ held }, { project });
    });
/** Queues a message for the project's main agent, as `queue` does: its
 * main conversation is never a chat that goes. Answers that agent's key too. */
const queueMain =
  ({ prepare: q, write }: Kit) =>
  (project: string, message: Waiting) =>
    write(() => {
      const id = rows.project(q, project)?.conversation;
      const main = id && rows.conversation(q, id);
      if (!main) return fail(new ProjectNotFound({ id: project }));
      const held = enqueue(q, main.id, message);
      return done({ held, key: main.key }, { project });
    });

// The budget filled again.

/** The person wrote in the conversation at `at`, as its journal says: once
 * per message, the budget is full again, what was held goes, and an archived
 * chat is back (`keptSchema`). Answers whether it changed. */
const personWrote =
  ({ prepare: q, write }: Kit) =>
  (conversation: string, at: number) =>
    write(() => {
      const project = rows.conversation(q, conversation)?.project;
      if (!project) return fail(new ConversationNotFound({ id: conversation }));
      const refilled =
        q(
          "UPDATE conversations SET person_at=?, budget=?, archived=NULL WHERE id=? AND person_at<?",
        ).run(at, AUTOMATIC_TURNS, conversation, at).changes === 1;
      if (refilled) release(q, conversation);
      return done(refilled, refilled ? { project } : undefined);
    });
/** The person's Continue: the budget is full again and what was held goes. */
const continueConversation =
  ({ prepare: q, write }: Kit) =>
  (conversation: string) =>
    write(() => {
      const project = rows.conversation(q, conversation)?.project;
      if (!project) return fail(new ConversationNotFound({ id: conversation }));
      q("UPDATE conversations SET budget=? WHERE id=?").run(AUTOMATIC_TURNS, conversation);
      release(q, conversation);
      return done(undefined, { project });
    });

// Sending what waits.

const nextOut =
  ({ prepare: q, read }: Kit) =>
  (to: Owner) =>
    read((): Waiting | undefined => {
      const row = q(
        "SELECT id,writer,text FROM outbox WHERE conversation=? AND held=0 ORDER BY seq LIMIT 1",
      ).get(to.conversation.id) as { id: string; writer: string | null; text: string } | undefined;
      if (!row) return undefined;
      const { id, writer, text } = row;
      return writer === null ? { id, text } : { id, text, from: writerOf(writer) };
    });
/** Its agent's journal keeps it now. */
const sent =
  ({ prepare: q, write }: Kit) =>
  (conversation: string, id: string) =>
    write(() => {
      q("DELETE FROM outbox WHERE conversation=? AND id=?").run(conversation, id);
      return done(undefined);
    });
/** The keys of agents with something to send them now, on the conversation's budget or any. */
const waitingToGo =
  ({ prepare: q, read }: Kit) =>
  (conversation?: string) =>
    read(
      () =>
        q(
          `SELECT DISTINCT c.key FROM outbox o
              JOIN conversations c ON c.id=o.conversation
              WHERE o.held=0 AND (@conversation IS NULL OR o.conversation=@conversation)`,
        )
          .pluck()
          .all({ conversation: conversation ?? null }) as string[],
    );

export const outboxOf = (kit: Kit) => ({
  queue: queue(kit),
  queueMain: queueMain(kit),
  personWrote: personWrote(kit),
  continue: continueConversation(kit),
  nextOut: nextOut(kit),
  sent: sent(kit),
  waitingToGo: waitingToGo(kit),
});
