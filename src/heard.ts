import type { AgentJournal } from "@matter/sdk";
import { Quark } from "@matter/sdk/backend";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Queue from "effect/Queue";
import { flushAll } from "./delivery.js";
import { endedTurns, journalLines, lastAnswer, personWrote, turnLines } from "./journals.js";
import { headOf, titleFrom } from "./model.js";
import { reopen, senderOf } from "./opening.js";
import { problemOf } from "./problem.js";
import { type Heard, type Identity, Roster } from "./roster.js";
import { type Owner, Store } from "./store.js";

/** What an agent shows when recording its journal failed in a way Projects doesn't know. */
const UNKEPT = { message: "Projects couldn't keep what this agent said." };

/** As much of a conversation's latest answer as a glance shows. */
const ANSWER_CHARS = 600;

/** Gets the agent again for the run: one that can't be got says so on itself. */
const reopenSoon = (owner: Identity) =>
  Effect.asVoid(Quark.background(Effect.ignore(reopen(owner))));

/** An untitled chat takes its title from the person's first words that
 * reached its agent, and its agent's place the title: words Stop gave back
 * to the box, or never sent, name nothing. */
const titled = Effect.fn(function* (
  owner: Extract<Identity, { kind: "conversation" }>,
  journal: AgentJournal,
) {
  const store = yield* Store;
  const chat = yield* store.conversation(owner.conversation);
  if (chat.kind !== "chat" || chat.titled) return;
  const title = journal.entries
    .flatMap((entry) =>
      entry.kind === "message" &&
      entry.from.kind === "person" &&
      (entry.delivery.state === "accepted" || entry.delivery.state === "unknown")
        ? (titleFrom(entry.text) ?? [])
        : [],
    )
    .at(0);
  if (title && (yield* store.titleChat(chat.id, title))) yield* reopenSoon(owner);
});

/** What `heard` says ended, and its whole journal on a reset: indexed under
 * the name the agent signs with, which `owner` gives. */
const indexed = Effect.fn(function* (
  { key, journal, news }: Heard,
  project: string,
  owner: Owner,
  turns: readonly string[],
) {
  const store = yield* Store;
  const name = yield* senderOf(owner);
  if (news.reset) yield* store.reindex(project, key, journalLines(journal.entries, name));
  else
    for (const turn of turns) {
      const lines = turnLines(journal.entries, turn, name);
      if (lines.length) yield* store.index(project, key, lines);
    }
});

/** Ended turns in `heard`'s news: none on a reset, which reads the journal whole. */
const turnsOf = ({ news }: Heard) => (news.reset ? [] : endedTurns(news.entries));

// Its name follows its engine, which Matter takes as it gets the agent again:
// after a switch, or as it first opens, named until then by what it was made on.
const renamedSoon = (heard: Heard) =>
  heard.before?.engine !== heard.journal.state.engine ? reopenSoon(heard.owner) : Effect.void;

const recordConversation = Effect.fn(function* (
  heard: Heard,
  owner: Extract<Identity, { kind: "conversation" }>,
) {
  const { key, journal, before, news } = heard;
  const store = yield* Store;
  const turns = turnsOf(heard);
  yield* renamedSoon(heard);
  if (news.reset || turns.length) {
    const conversation = yield* store.conversation(owner.conversation);
    yield* indexed(heard, owner.project, { kind: "conversation", conversation }, turns);
    const answer = lastAnswer(journal.entries);
    yield* (yield* Roster).answered(
      key,
      answer && {
        text:
          answer.text.length > ANSWER_CHARS ? `${headOf(answer.text, ANSWER_CHARS)}…` : answer.text,
        at: answer.at,
      },
    );
  }
  const at = personWrote(news.reset ? journal.entries : news.entries);
  if (at !== undefined) {
    // The person wrote: what waited for them goes.
    if (yield* store.personWrote(owner.conversation, at)) yield* flushAll(owner.conversation);
    yield* titled(owner, journal);
  }
  if (!journal.state.settled && before?.settled !== false)
    yield* store.workedOn(owner.conversation);
});

/** Records every journal Matter says, in the order said, for the run. What
 * Projects couldn't keep of one shows on its agent, whose journal is read
 * again whole on Try again; whatever stopped it, the rest are still heard,
 * and the open that waits on a handle's first ends as recording it did. */
export const hearing = Effect.gen(function* () {
  const roster = yield* Roster;
  /** Records it by `work`: what Projects couldn't keep shows on the agent, and
   * the open waiting on it ends as recording did. */
  const kept = <E extends { readonly message: string }, R>(
    heard: { readonly key: string; readonly recorded?: Deferred.Deferred<void, E> | undefined },
    work: Effect.Effect<void, E, R>,
  ) =>
    work.pipe(
      Effect.tapError((failure) => roster.unrecorded(heard.key, problemOf(failure))),
      Effect.tapDefect((defect) =>
        Effect.logError("Recording an agent's journal failed unexpectedly", defect).pipe(
          Effect.andThen(roster.unrecorded(heard.key, UNKEPT)),
        ),
      ),
      Effect.onExit((exit) => (heard.recorded ? Deferred.done(heard.recorded, exit) : Effect.void)),
      Effect.exit,
      Effect.asVoid,
    );
  return yield* Effect.forever(
    Effect.flatMap(Queue.take(roster.news), (heard) =>
      kept(heard, recordConversation(heard, heard.owner)),
    ),
  );
});
