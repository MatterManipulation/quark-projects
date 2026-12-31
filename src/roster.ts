// The agents Projects holds for the run: one entry per agent key, made the
// first time Projects needs the agent and forgotten whole when the agent and
// its row have gone. An entry owns a scope: Matter's handle, the fiber that
// follows its journal, and everything else of that agent end with it.
import type {
  AgentDescriptor,
  AgentJournal,
  AgentNews,
  CodedFailure,
  MatterFailure,
} from "@matter/sdk";
import { Agents, type QuarkAgent, type QuarkState, State } from "@matter/sdk/backend";
import * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Ref from "effect/Ref";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";
import {
  AgentNotFound,
  type ChatNotFound,
  type ConversationNotFound,
  type ProjectNotFound,
  type ProjectsReadFailed,
  type ProjectsWriteFailed,
} from "./errors.js";
import { statusOf } from "./journals.js";
import { type Problem, problemOf } from "./problem.js";
import { type AgentLive, projectsService } from "./service.js";
import { Store } from "./store.js";

export type Identity = {
  readonly kind: "conversation";
  readonly project: string;
  readonly conversation: string;
};

type Storage = ProjectsReadFailed | ProjectsWriteFailed;
/** Why Projects couldn't record what a conversation's journal said: a row it
 * reads or writes, its chat's title among them. */
export type ConversationUnrecorded =
  | ChatNotFound
  | ConversationNotFound
  | ProjectNotFound
  | Storage;
/** Whose a handle is, and the open that waits on its first journal being
 * recorded, which ends as recording it did: what the open answers has been
 * heard, and one Projects couldn't keep fails it. */
type Recording = {
  readonly owner: Identity;
  readonly recorded: Deferred.Deferred<void, ConversationUnrecorded>;
};

/** What an agent's journal says now, as Matter said it: `before`, its state
 * as it said last, none the first time Projects hears this handle of it; the
 * first carries its handle's `recorded`. */
interface Said {
  readonly key: string;
  readonly journal: AgentJournal;
  readonly before: AgentJournal["state"] | undefined;
  readonly news: AgentNews;
}
export type Heard = Said & { readonly owner: Identity; readonly recorded?: Recording["recorded"] };

/** Matter's handle, what it was got with, its journal as last said, and the
 * scope its updates end with. */
interface Opened {
  readonly agent: QuarkAgent;
  readonly descriptor: AgentDescriptor;
  readonly journal: AgentJournal;
  readonly scope: Scope.Closeable;
}
/** What Projects knows of an agent now. */
interface Seen {
  readonly opened?: Opened | undefined;
  /** Projects deleted it in Matter: nothing opens it again, and its entry
   * stays, refusing, until its row has gone and it is forgotten. */
  readonly removed?: true;
  /** Why Projects couldn't open it, give it its work, record what it said or delete it. */
  readonly problem?: Problem | undefined;
  /** Why what waits for it couldn't go. */
  readonly undelivered?: Problem | undefined;
  /** A conversation's latest answer, its start, and when. */
  readonly answer?: { readonly text: string; readonly at: number } | undefined;
}
interface Entry {
  readonly scope: Scope.Closeable;
  /** One open at a time: the next sees what the last got it with. */
  readonly opening: Semaphore.Semaphore;
  /** What waits for it goes one at a time, in order. */
  readonly sending: Semaphore.Semaphore;
  readonly seen: Ref.Ref<Seen>;
}

/** What the window sees of an agent, derived from what Projects holds of it alone. */
const viewOf = ({ opened, problem, undelivered, answer }: Seen): AgentLive | undefined => {
  const trouble = problem ?? undelivered;
  if (!opened && !trouble) return undefined;
  return {
    ...(opened ? { status: statusOf(opened.journal) } : {}),
    ...(trouble ? { problem: trouble } : {}),
    ...(answer ? { answer } : {}),
  };
};

/** Matter's codes for an agent, Projects or Matter going away, and Projects'
 * own for a chat or project that goes: not that the agent can't work, so
 * nothing shows on it. */
const PASSING: ReadonlySet<string> = new Set([
  "ABORTED",
  "CHAT_DELETING",
  "PROJECT_DELETING",
  "INSTALLATION_REMOVED",
  "AGENTS_UNAVAILABLE",
  "AGENT_ENDED",
]);
export const passing = (failure: CodedFailure): boolean => PASSING.has(failure.code);

/** How much news waits to be recorded before the journals that say it wait too. */
const NEWS_WAITING = 256;

/** What the roster holds for the run. */
interface Run {
  readonly store: typeof Store.Service;
  readonly scope: Scope.Scope;
  readonly live: QuarkState<typeof projectsService.live>;
  readonly entries: Ref.Ref<ReadonlyMap<string, Entry>>;
  /** One entry is made at a time, so a key never gets two. */
  readonly making: Semaphore.Semaphore;
  /** The projects and chats being deleted. */
  readonly going: Ref.Ref<ReadonlySet<string>>;
  readonly news: Queue.Queue<Heard>;
}

const known = (run: Run, key: string) => Effect.map(Ref.get(run.entries), (all) => all.get(key));

/** The entry for `key`, made the first time from whose the store says it is;
 * none once Projects no longer has that agent. */
const hold = (run: Run, key: string): Effect.Effect<Entry | undefined, ProjectsReadFailed> =>
  run.making.withPermit(
    Effect.gen(function* () {
      const entry = yield* known(run, key);
      if (entry) return entry;
      const owner = yield* run.store.owner(key);
      if (!owner) return undefined;
      const made: Entry = {
        scope: yield* Scope.fork(run.scope),
        opening: yield* Semaphore.make(1),
        sending: yield* Semaphore.make(1),
        seen: yield* Ref.make<Seen>({}),
      };
      yield* Ref.update(run.entries, (all) => new Map(all).set(key, made));
      return made;
    }),
  );

/** Tells the window what it sees of the agent now, when that changed. */
const show = (run: Run, key: string, entry: Entry) =>
  Effect.gen(function* () {
    const view = viewOf(yield* Ref.get(entry.seen));
    const shown = (yield* run.live.get).agents[key];
    if (Equal.equals(shown, view)) return;
    yield* run.live.change((draft) => {
      if (view) draft.agents[key] = view;
      else delete draft.agents[key];
    });
  });
const see = (run: Run, entry: Entry | undefined, key: string, change: (seen: Seen) => Seen) =>
  entry ? Effect.andThen(Ref.update(entry.seen, change), show(run, key, entry)) : Effect.void;

/** The entry to show a problem on, made if Projects holds none yet: a chat
 * whose deletion stops shows why though nothing opened it this run. */
const toShowOn = (run: Run, key: string) =>
  hold(run, key).pipe(
    Effect.catch((failure) =>
      Effect.as(Effect.logWarning("An agent's problem couldn't be shown", failure), undefined),
    ),
  );

/** Follows the journal of a handle just got: its first value makes the handle
 * the entry's, in place of the one before, and answers `first`; recording
 * it answers `recording`'s open. A journal that ends, but for its handle being put away,
 * leaves the entry with no handle, so the next open gets one again. One Matter
 * can't read fails the open that waits on its first value with Matter's word. */
const follow = (
  run: Run,
  key: string,
  entry: Entry,
  got: Omit<Opened, "journal">,
  first: Deferred.Deferred<QuarkAgent, AgentNotFound | MatterFailure>,
  recording: Recording,
) =>
  Stream.runForEach(got.agent.changes, ({ value, news: said }) =>
    Effect.gen(function* () {
      const before = yield* Ref.modify(entry.seen, (seen) => [
        seen.opened,
        { ...seen, opened: { ...got, journal: value } },
      ]);
      if (before && before.scope !== got.scope) yield* Scope.close(before.scope, Exit.void);
      yield* show(run, key, entry);
      const isFirst = !(yield* Deferred.isDone(first));
      const heard = { key, journal: value, before: before?.journal.state, news: said };
      yield* Queue.offer(run.news, isFirst ? { ...heard, ...recording } : whose(heard, recording));
      yield* Deferred.succeed(first, got.agent);
    }),
  ).pipe(
    // Matter fails a journal only as it is first read, before its first
    // value: the open that waits on it fails, and shows it on the agent.
    Effect.catch((failure) => Deferred.fail(first, failure)),
    Effect.onExit((exit) =>
      Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause)
        ? Effect.void
        : see(run, entry, key, (seen) =>
            seen.opened?.scope === got.scope ? { ...seen, opened: undefined } : seen,
          ),
    ),
    // A journal that ends before its first value refuses the open that waits on it.
    Effect.ensuring(Deferred.fail(first, new AgentNotFound({ agent: "named" }))),
  );

/** `heard` as its handle's owner's, without the open that waited on its first. */
const whose = (heard: Said, { owner }: Recording): Heard => ({ ...heard, owner });

const reopen = (
  run: Run,
  key: string,
  entry: Entry,
  descriptor: AgentDescriptor,
  recording: (recorded: Deferred.Deferred<void, ConversationUnrecorded>) => Recording,
) =>
  Effect.gen(function* () {
    const { opened, removed } = yield* Ref.get(entry.seen);
    if (removed) return yield* new AgentNotFound({ agent: "named" });
    // Matter's failure to open it again holds until it is got again.
    if (opened && Equal.equals(opened.descriptor, descriptor) && !opened.journal.failure)
      return opened.agent;
    const scope = yield* Scope.fork(entry.scope);
    const first = yield* Deferred.make<QuarkAgent, AgentNotFound | MatterFailure>();
    const recorded = yield* Deferred.make<void, ConversationUnrecorded>();
    return yield* Effect.gen(function* () {
      const agent = yield* Agents.open({ ...descriptor, key }).pipe(Scope.provide(scope));
      yield* Effect.forkIn(
        follow(run, key, entry, { agent, descriptor, scope }, first, recording(recorded)),
        scope,
      );
      yield* Deferred.await(first);
      yield* Deferred.await(recorded);
      // Got again: what Projects couldn't do with it before says nothing now.
      yield* see(run, entry, key, (seen) => ({ ...seen, problem: undefined }));
      return agent;
    }).pipe(Effect.onError(() => Scope.close(scope, Exit.void)));
  });

/** Matter's handle of the agent under `key`, got with `descriptor`, again
 * when that changed (as its instructions do), once its journal as it stands
 * is recorded: a failure to open it shows on the agent. It opens for the run,
 * not for whoever asked: a call that ends meanwhile leaves it opening. */
const open = (
  run: Run,
  key: string,
  descriptor: AgentDescriptor,
  recording: (recorded: Deferred.Deferred<void, ConversationUnrecorded>) => Recording,
): Effect.Effect<
  QuarkAgent,
  AgentNotFound | ProjectsReadFailed | MatterFailure | ConversationUnrecorded,
  Agents
> =>
  Effect.gen(function* () {
    const entry = yield* hold(run, key);
    if (!entry) return yield* new AgentNotFound({ agent: "named" });
    const opening = entry.opening
      .withPermit(reopen(run, key, entry, descriptor, recording))
      .pipe(
        Effect.tapError((failure) =>
          passing(failure)
            ? Effect.void
            : see(run, entry, key, (seen) => ({ ...seen, problem: problemOf(failure) })),
        ),
      );
    return yield* Fiber.join(yield* Effect.forkIn(opening, entry.scope));
  });

/** Deletes the agent under `key` in Matter, once what was on its way to it has
 * gone or failed. One Matter never made has no record to delete. From then
 * nothing opens it again: its entry stays, refusing, until whoever removed it
 * has deleted its row and forgets it, so nothing makes it anew in between. */
const removeOne = <E, R>(
  run: Run,
  key: string,
  recorded: Effect.Effect<readonly { key: string; descriptor: AgentDescriptor }[], E, R>,
) =>
  Effect.gen(function* () {
    const entry = yield* hold(run, key);
    if (!entry) return;
    yield* entry.sending.withPermit(
      entry.opening.withPermit(
        Effect.gen(function* () {
          const { opened, removed } = yield* Ref.get(entry.seen);
          if (removed) return;
          if (opened) yield* opened.agent.delete();
          else {
            const record = (yield* recorded).find((each) => each.key === key);
            if (record)
              yield* Effect.scoped(
                Effect.flatMap(Agents.open({ ...record.descriptor, key }), (agent) =>
                  agent.delete(),
                ),
              );
          }
          yield* Ref.update(
            entry.seen,
            (seen): Seen => ({ ...seen, opened: undefined, removed: true }),
          );
        }),
      ),
    );
  });

/** Deletes the agents under `keys`, one after another. Matter's list, which
 * reads the record of every agent of every project, is read once for them all. */
const remove = (run: Run, keys: readonly string[]) =>
  Effect.gen(function* () {
    const recorded = yield* Effect.cached(Agents.list);
    for (const key of keys) yield* removeOne(run, key, recorded);
  });

/** Matter's record of an agent Projects hasn't open takes what `describe`
 * says it is told now (its name, place and instructions), read and applied
 * under the same permit as an open, so older words never land after newer
 * ones, its journal unread: whatever names it says the new name at once. One
 * open now is got again by `open`; one removed, or one `describe` leaves out,
 * is left. A refusal shows on the agent, as an open's does; only an open
 * that records its journal clears a problem, as this reads none. */
const retold = <E extends CodedFailure, R>(
  run: Run,
  key: string,
  describe: Effect.Effect<AgentDescriptor | undefined, E, R>,
) =>
  Effect.gen(function* () {
    const entry = yield* hold(run, key);
    if (!entry) return;
    yield* entry.opening.withPermit(
      Effect.gen(function* () {
        const { opened, removed } = yield* Ref.get(entry.seen);
        if (opened || removed) return;
        const descriptor = yield* describe;
        if (!descriptor) return;
        yield* Effect.scoped(Agents.open({ ...descriptor, key }));
      }).pipe(
        Effect.tapError((failure) =>
          passing(failure)
            ? Effect.void
            : see(run, entry, key, (seen) => ({ ...seen, problem: problemOf(failure) })),
        ),
      ),
    );
  });

/** The agent went, its row too: all Projects held of it goes with it. */
const forget = (run: Run, key: string) =>
  Effect.gen(function* () {
    const entry = yield* Ref.modify(run.entries, (all) => {
      const rest = new Map(all);
      rest.delete(key);
      return [all.get(key), rest];
    });
    if (entry) yield* Scope.close(entry.scope, Exit.void);
    yield* run.live.change((draft) => {
      delete draft.agents[key];
    });
  });

/** What Projects couldn't record of what the agent said: it says why, and its
 * handle is put away, so Try again gets it again and reads its journal whole. */
const unrecorded = (run: Run, key: string, problem: Problem) =>
  Effect.gen(function* () {
    const entry = yield* known(run, key);
    if (!entry) return;
    const { opened } = yield* Ref.get(entry.seen);
    yield* see(run, entry, key, (seen) => ({ ...seen, opened: undefined, problem }));
    if (opened) yield* Scope.close(opened.scope, Exit.void);
  });

/** Runs `work`, the project's deletion, with the project marked as going;
 * refused while it already goes. */
const whileGoing = <A, E, R, F>(run: Run, id: string, refused: F, work: Effect.Effect<A, E, R>) =>
  Effect.acquireUseRelease(
    Ref.modify(run.going, (all) => [!all.has(id), new Set(all).add(id)] as const),
    (first): Effect.Effect<A, E | F, R> => (first ? work : Effect.fail(refused)),
    (first) =>
      first
        ? Ref.update(run.going, (all) => new Set([...all].filter((each) => each !== id)))
        : Effect.void,
  );

const seenOf = (run: Run, key: string) =>
  Effect.flatMap(known(run, key), (entry) =>
    entry ? Ref.get(entry.seen) : Effect.succeed(undefined),
  );
/** What Projects couldn't do with the agent (`problem`: open it, give it its
 * work or delete it; `undelivered`: send what waits for it), or that it now could. */
const trouble = (
  run: Run,
  key: string,
  kind: "problem" | "undelivered",
  problem: Problem | undefined,
) =>
  Effect.flatMap(problem ? toShowOn(run, key) : known(run, key), (entry) =>
    see(run, entry, key, (seen) => ({ ...seen, [kind]: problem })),
  );
/** Runs `work` in the agent's own order of what is sent to it: nothing when
 * Projects no longer has the agent. */
const inOrder = <E, R>(run: Run, key: string, work: Effect.Effect<void, E, R>) =>
  Effect.flatMap(hold(run, key), (entry) => (entry ? entry.sending.withPermit(work) : Effect.void));

const make = Effect.gen(function* () {
  const run: Run = {
    store: yield* Store,
    scope: yield* Effect.scope,
    live: yield* State.memory(projectsService.live, { ready: false, agents: {} }),
    entries: yield* Ref.make<ReadonlyMap<string, Entry>>(new Map()),
    making: yield* Semaphore.make(1),
    going: yield* Ref.make<ReadonlySet<string>>(new Set()),
    news: yield* Queue.bounded<Heard>(NEWS_WAITING),
  };
  return {
    /** What each agent is doing, as the window reads it. */
    live: run.live,
    /** Every journal Matter says, in the order said: taken by the one fiber that records them. */
    news: run.news as Queue.Dequeue<Heard>,
    /** A conversation's agent, by its key and whose it is. */
    openConversation: (key: string, owner: Identity, descriptor: AgentDescriptor) =>
      open(run, key, descriptor, (recorded: Deferred.Deferred<void, ConversationUnrecorded>) => ({
        owner,
        recorded,
      })),
    /** The agent's journal as Matter last said it, while Projects has it open. */
    journal: (key: string) => Effect.map(seenOf(run, key), (seen) => seen?.opened?.journal),
    /** What the window sees of the agent under `key`. */
    seen: (key: string) => Effect.map(seenOf(run, key), (seen) => seen && viewOf(seen)),
    trouble: (key: string, kind: "problem" | "undelivered", problem: Problem | undefined) =>
      trouble(run, key, kind, problem),
    unrecorded: (key: string, problem: Problem) => unrecorded(run, key, problem),
    /** A conversation's latest answer, for a project's box and the sidebar. */
    answered: (key: string, answer: Seen["answer"]) =>
      Effect.flatMap(known(run, key), (entry) =>
        see(run, entry, key, (seen) => ({ ...seen, answer })),
      ),
    inOrder: <E, R>(key: string, work: Effect.Effect<void, E, R>) => inOrder(run, key, work),
    /** A closed agent Matter keeps takes what it is told now, unopened. */
    retold: <E extends CodedFailure, R>(
      key: string,
      describe: Effect.Effect<AgentDescriptor | undefined, E, R>,
    ) => retold(run, key, describe),
    remove: (keys: readonly string[]) => remove(run, keys),
    forget: (key: string) => forget(run, key),
    /** Whether the project is being deleted: it opens and starts no agent until it's gone. */
    /** Whether a project or a chat is being deleted: nothing of it opens or starts until it's gone. */
    isGoing: (id: string) => Effect.map(Ref.get(run.going), (all) => all.has(id)),
    /** Runs `work`, the deletion of the project or chat `id`, guarded for the
     * run; refused with `refused` while it already goes. */
    whileGoing: <A, E, R, F>(id: string, refused: F, work: Effect.Effect<A, E, R>) =>
      whileGoing(run, id, refused, work),
  };
});

export class Roster extends Context.Service<Roster, Effect.Success<typeof make>>()(
  "@matter/projects/Roster",
) {
  static readonly layer = Layer.effect(Roster, make);
}
