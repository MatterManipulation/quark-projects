// Matter's agents as a test plays them: Matter's own `Agents` service over
// journals the test writes, recording what Projects asks of them, and
// keeping Matter's rules where Projects leans on them (src/quark-host/
// agents-service.ts, src/sdk/agent-journal.ts and src/agent/
// quark-session-descriptor.ts in Matter, as of Kit .15): an open is a scoped
// acquisition that reads no journal, its changes reading it as they are first
// followed, subscribed before the read, and failing with Matter's failure
// when it can't be read; each news reaches a handle with
// the journal it made; a message to a working agent goes into its turn; a
// failure to open again holds until the agent is opened again; an agent
// asked for again keeps its folder, engine, choices and access.
import { stat } from "node:fs/promises";
import type {
  AgentDescriptor,
  AgentEntry,
  AgentJournal,
  AgentNews,
  AgentState,
  CallAgent,
  MatterFailure,
} from "@matter/sdk";
import { CodedError } from "@matter/sdk";
import { Agents, Palette, type QuarkAgent } from "@matter/sdk/backend";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";
import * as SubscriptionRef from "effect/SubscriptionRef";

export const idle: AgentState = {
  engine: "claude",
  connection: "ready",
  running: false,
  settled: true,
  options: [],
  waiting: [],
};
export const working: AgentState = { ...idle, running: true, settled: false };

/** One of Matter's failures, as it reaches Projects: its code, words and fields. */
export const failure = (
  code: string,
  message: string,
  fields: Readonly<Record<string, string>> = {},
): MatterFailure => {
  class Refused extends CodedError<Refused>()(code, {
    fields: Object.fromEntries(Object.keys(fields).map((name) => [name, Schema.String])),
    message,
  }) {}
  return new Refused(fields as never) as unknown as MatterFailure;
};

/** What Matter does that a test holds: it has `reached` the step (with what
 * it was asked), and goes on once `release` is done. */
export interface Held<A = void> {
  readonly reached: Deferred.Deferred<A>;
  readonly release: Deferred.Deferred<void>;
}

type Outcome = Extract<AgentEntry, { kind: "turn" }>["outcome"];
type Asked = Parameters<(typeof Agents.Service)["open"]>[0];
/** A turn as its journal ends it, with the agent's final reply when it gave one. */
export function turnEnd(turn: string, outcome: Outcome, reply?: string, at = 10): AgentEntry[] {
  return [
    ...(reply
      ? [{ kind: "reply" as const, id: `r-${turn}`, at, turn, text: reply, final: true as const }]
      : []),
    { kind: "turn", id: turn, at: at + 1, outcome },
  ];
}

/** One news as Matter publishes it: the journal it made, with it. */
interface Said {
  readonly key: string;
  readonly seq: number;
  readonly value: AgentJournal;
  readonly news: AgentNews;
}

export const scriptedAgents = Effect.fn(function* () {
  /** Each agent Matter keeps, as last described. */
  const made = new Map<string, AgentDescriptor>();
  /** Every open, in order, and how many there have been, to wait on. */
  const opens: { key: string; descriptor: AgentDescriptor }[] = [];
  /** How many agents each reading of Matter's list read. */
  const listed: number[] = [];
  const opened = yield* SubscriptionRef.make(0);
  /** How many handles of each key Projects holds now: an open's scope ends one. */
  const handles = yield* SubscriptionRef.make<ReadonlyMap<string, number>>(new Map());
  const journals = new Map<string, AgentJournal>();
  /** Every message Projects sent an agent, in order. */
  const sent = yield* SubscriptionRef.make<
    readonly { key: string; id: string; text: string; from: CallAgent | undefined }[]
  >([]);
  const toldOf = (all: readonly { key: string; text: string }[], key: string) =>
    all.filter((each) => each.key === key).map((each) => each.text);
  const deleted: string[] = [];
  /** Keys whose next open or message fails, and how. */
  const refuseOpen = new Map<string, MatterFailure>();
  const refuseTell = new Map<string, MatterFailure>();
  const refuseDelete = new Map<string, MatterFailure>();
  /** Keys whose journal Matter can't read, the next time it is first followed. */
  const refuseJournal = new Map<string, MatterFailure>();
  /** Keys whose next message Matter journals but whose sending then fails, as a lost answer. */
  const failAfterTell = new Map<string, MatterFailure>();
  /** Keys whose journal ends before it says anything, as when Matter's agents go. */
  const journalEnds = new Set<string>();
  /** Keys whose journal says nothing at all, not even what it holds. */
  const journalSilent = new Set<string>();
  /** Keys whose next open, message or delete waits on the test. */
  const holdingOpen = new Map<string, Held<Asked>>();
  const holdingTell = new Map<string, Held<string>>();
  const holdingDelete = new Map<string, Held>();
  /** The refusal for `key` in `refusals`, taken once. */
  const refused = (refusals: Map<string, MatterFailure>, key: string) => {
    const found = refusals.get(key);
    refusals.delete(key);
    return found ? Effect.fail(found) : Effect.void;
  };
  /** Waits there if the test holds `key`'s next step, once. */
  const pass = <A>(holding: Map<string, Held<A>>, key: string, asked: A) =>
    Effect.suspend(() => {
      const held = holding.get(key);
      if (!held) return Effect.void;
      holding.delete(key);
      return Deferred.succeed(held.reached, asked).pipe(
        Effect.andThen(Deferred.await(held.release)),
      );
    });
  const hold = <A>(holding: Map<string, Held<A>>, key: string) =>
    Effect.gen(function* () {
      const held: Held<A> = {
        reached: yield* Deferred.make<A>(),
        release: yield* Deferred.make<void>(),
      };
      holding.set(key, held);
      return held;
    });
  const said = yield* PubSub.unbounded<Said>();
  let seq = 0;
  const journal = (key: string): AgentJournal => journals.get(key) ?? { state: idle, entries: [] };
  /** `key`'s journal is `value` now, which `news` says: published together. */
  const publish = (key: string, value: AgentJournal, news: AgentNews) =>
    Effect.suspend(() => {
      journals.set(key, value);
      return PubSub.publish(said, { key, seq: ++seq, value, news });
    });
  let turns = 0;

  /** News of `key`, as Matter brings it: its journal takes the entries, by
   * ID, and a failure it holds stays until the agent is opened again. */
  const news = (key: string, change: { state?: AgentState; entries?: readonly AgentEntry[] }) =>
    Effect.suspend(() => {
      const prior = journal(key);
      const byId = new Map(prior.entries.map((entry) => [entry.id, entry]));
      for (const entry of change.entries ?? []) byId.set(entry.id, entry);
      return publish(
        key,
        { ...prior, state: change.state ?? prior.state, entries: [...byId.values()] },
        { ...(change.state ? { state: change.state } : {}), entries: change.entries ?? [] },
      );
    });
  /** The turn `key` has started and not ended, if any. */
  const running = (key: string): string | undefined => {
    const { entries } = journal(key);
    const ended = new Set(entries.flatMap((entry) => (entry.kind === "turn" ? [entry.id] : [])));
    return entries.findLast(
      (entry): entry is Extract<AgentEntry, { kind: "start" }> =>
        entry.kind === "start" && !ended.has(entry.turn),
    )?.turn;
  };
  /** The turn `key` runs now: the one its latest message went into. */
  const turnOf = (key: string): string => {
    const message = journal(key).entries.findLast(
      (entry): entry is Extract<AgentEntry, { kind: "message" }> => entry.kind === "message",
    );
    if (!message || !("turn" in message.delivery) || !message.delivery.turn)
      throw new Error(`${key} runs no turn`);
    return message.delivery.turn;
  };
  /** Ends the turn `key` runs, and it comes to rest, its choices as they were. */
  const finish = (key: string, outcome: Outcome, reply?: string) =>
    news(key, {
      state: { ...journal(key).state, running: false, settled: true },
      entries: turnEnd(turnOf(key), outcome, reply),
    });
  /** A message as an agent takes it: into the turn it runs, or starting one
   * at rest, which runs until the test ends it. */
  const take = (
    key: string,
    from: Extract<AgentEntry, { kind: "message" }>["from"],
    id: string,
    text: string,
  ) =>
    Effect.suspend(() => {
      const now = journal(key).state;
      const at = ++turns;
      const current = now.settled ? undefined : running(key);
      if (current) {
        const turn = current;
        return news(key, {
          entries: [{ kind: "message", id, at, from, text, delivery: { state: "accepted", turn } }],
        });
      }
      const turn = `turn-${at}`;
      return news(key, {
        state: { ...now, running: true, settled: false },
        entries: [
          { kind: "start", id: `s-${turn}`, at, turn },
          { kind: "message", id, at, from, text, delivery: { state: "accepted", turn } },
        ],
      });
    });

  /** A handle on `key`'s journal from `subscription`, taken before the snapshot. */
  const handle = (
    key: string,
    changes: Stream.Stream<
      { readonly value: AgentJournal; readonly news: AgentNews },
      MatterFailure
    >,
  ): QuarkAgent => ({
    key,
    changes,
    tell: (message) =>
      Effect.gen(function* () {
        const {
          id = `sent-${++turns}`,
          text,
          from,
        } = typeof message === "string" ? { text: message, from: undefined } : message;
        yield* pass(holdingTell, key, id);
        yield* refused(refuseTell, key);
        // A repeated message ID sends once.
        if (journal(key).entries.some((entry) => entry.id === id)) return;
        yield* take(key, { kind: "quark" }, id, text);
        yield* SubscriptionRef.update(sent, (all) => [...all, { key, id, text, from }]);
        yield* refused(failAfterTell, key);
      }),
    stop: () => Effect.die("Projects deletes an agent to stop its work"),
    answerQuestion: () => Effect.die("Projects answers no agent's question"),
    retry: () => Effect.void,
    setOption: () => Effect.die("Projects changes no agent's options"),
    switchEngine: () => Effect.die("Projects moves no agent to another engine"),
    delete: () =>
      pass(holdingDelete, key, undefined).pipe(
        Effect.andThen(refused(refuseDelete, key)),
        Effect.andThen(
          Effect.sync(() => {
            deleted.push(key);
            made.delete(key);
            journals.delete(key);
          }),
        ),
      ),
    read: (page) => Effect.sync(() => journal(key).entries.slice(page * 100, page * 100 + 100)),
    fork: () => Effect.die("Projects forks no agent itself"),
    send: () => Effect.die("Projects tells its agents as itself"),
  });

  /** One handle more of `key` for the scope: fewer again as it ends. */
  const acquired = (key: string) =>
    Effect.acquireRelease(
      SubscriptionRef.update(handles, (all) => new Map(all).set(key, (all.get(key) ?? 0) + 1)),
      () =>
        SubscriptionRef.update(handles, (all) => {
          const rest = new Map(all);
          const left = (all.get(key) ?? 1) - 1;
          if (left > 0) rest.set(key, left);
          else rest.delete(key);
          return rest;
        }),
    );

  /** What Matter keeps of an agent asked for: a new one in a folder that is
   * there; one it has, by its folder, with the engine, choices and access it
   * started with, the rest as asked now. */
  const recorded = (key: string, descriptor: Omit<Asked, "key">) =>
    Effect.gen(function* () {
      const before = made.get(key);
      if (before && before.folder !== descriptor.folder)
        return yield* Effect.fail(
          failure("AGENT_DESCRIPTOR_CHANGED", "This agent was recorded with another folder.", {
            folder: before.folder,
          }),
        );
      if (!before) {
        const folder = yield* Effect.promise(() => stat(descriptor.folder).catch(() => undefined));
        if (!folder?.isDirectory())
          return yield* Effect.fail(
            failure("AGENT_FOLDER_MISSING", `${descriptor.folder} isn't a folder.`, {
              folder: descriptor.folder,
            }),
          );
      }
      const { engine: asked, choices, access, ...rest } = descriptor;
      return before
        ? {
            ...rest,
            engine: before.engine,
            ...(before.choices ? { choices: before.choices } : {}),
            ...(before.access ? { access: before.access } : {}),
          }
        : {
            ...rest,
            engine: asked ?? "claude",
            ...(choices ? { choices } : {}),
            ...(access ? { access } : {}),
          };
    });

  const agents: typeof Agents.Service = {
    open: ({ key, ...descriptor }) =>
      Effect.gen(function* () {
        // What the open took, for the scope; Kit .15 reads no journal here.
        const scope = yield* Effect.scope;
        yield* acquired(key);
        yield* pass(holdingOpen, key, { key, ...descriptor });
        yield* refused(refuseOpen, key);
        const before = made.has(key);
        const described = yield* recorded(key, descriptor);
        opens.push({ key, descriptor: described });
        made.set(key, described);
        // Getting it again opens it again: Matter's failure holds until then.
        const { failure: _held, ...kept } = journal(key);
        const snapshot: AgentJournal = before
          ? kept
          : { ...kept, state: { ...kept.state, engine: described.engine } };
        journals.set(key, snapshot);
        // The journal is read as its changes are first followed: subscribed
        // first, for the open's scope, so news that outruns the read counts;
        // a read Matter refuses fails the stream.
        const changes = Stream.unwrap(
          Effect.gen(function* () {
            yield* refused(refuseJournal, key);
            if (journalEnds.has(key)) return Stream.empty;
            if (journalSilent.has(key)) return Stream.never;
            const subscription = yield* PubSub.subscribe(said).pipe(Scope.provide(scope));
            const from = seq;
            return Stream.concat(
              Stream.make({ value: journal(key), news: { reset: true } as AgentNews }),
              Stream.fromSubscription(subscription).pipe(
                Stream.filter((each) => each.key === key && each.seq > from),
                Stream.map(({ value, news }) => ({ value, news })),
              ),
            );
          }),
        );
        yield* SubscriptionRef.update(opened, (n) => n + 1);
        return handle(key, changes);
      }),
    list: Effect.sync(() => {
      listed.push(made.size);
      return [...made].map(([key, descriptor]) => ({
        key,
        descriptor,
        engine: journals.get(key)?.state.engine ?? descriptor.engine,
      }));
    }),
    options: () => Effect.die("Projects leaves model choices to Matter"),
    tell: () => Effect.die("Projects tells no agent but its own"),
    // The engine a project's main agent is named by, on the person's default.
    engines: Effect.succeed([
      {
        id: "claude",
        name: "Claude",
        fork: "anywhere",
        side: true,
        asksEveryTime: false,
        signIn: "none",
        account: "",
      },
    ] as const),
    statuses: Stream.die("Projects follows each agent's own journal"),
    changes: Stream.empty,
  };

  /** Waits until `holds` is true of what `ref` holds, answering that. */
  const until = <A>(ref: SubscriptionRef.SubscriptionRef<A>, holds: (value: A) => boolean) =>
    SubscriptionRef.changes(ref).pipe(
      Stream.filter(holds),
      Stream.runHead,
      Effect.flatMap(Effect.fromOption),
      Effect.orDie,
    );

  /** Every index Projects gave Matter's palette, in order, and with what search. */
  const published = yield* SubscriptionRef.make<
    readonly Parameters<(typeof Palette.Service)["publish"]>[]
  >([]);

  return {
    /** Matter's agents, and a palette that keeps every index it is given. */
    layer: Layer.merge(
      Layer.succeed(Agents, agents),
      Layer.succeed(Palette, {
        publish: (...index) => SubscriptionRef.update(published, (all) => [...all, index]),
      } as typeof Palette.Service),
    ),
    made,
    opens,
    listed,
    /** The agent under `key` as Matter was last asked to keep it, once `holds` is true of that. */
    madeAs: (key: string, holds: (made: AgentDescriptor | undefined) => boolean) =>
      Effect.map(
        until(opened, () => holds(made.get(key))),
        () => made.get(key),
      ),
    /** The handles Projects holds of `key` now, once `holds` is true of their count. */
    handles: (key: string, holds: (count: number) => boolean) =>
      Effect.map(
        until(handles, (all) => holds(all.get(key) ?? 0)),
        (all) => all.get(key) ?? 0,
      ),
    /** Every index the palette took, once `holds` is true of them. */
    published: (
      holds: (all: readonly Parameters<(typeof Palette.Service)["publish"]>[]) => boolean,
    ) => until(published, holds),
    sent,
    deleted,
    refuseOpen,
    refuseTell,
    refuseDelete,
    refuseJournal,
    failAfterTell,
    journalEnds,
    journalSilent,
    /** Holds `key`'s next open until the test releases it. */
    holdOpen: (key: string) => hold(holdingOpen, key),
    /** Holds `key`'s next message until the test releases it: `reached` with its ID. */
    holdTell: (key: string) => hold(holdingTell, key),
    /** Holds `key`'s next delete until the test releases it. */
    holdDelete: (key: string) => hold(holdingDelete, key),
    journal,
    news,
    finish,
    /** The person writes to `key`'s agent, which takes it into its turn, or starts one. */
    personWrites: (key: string, text: string, at?: number) =>
      take(key, { kind: "person" }, `person-${++turns}`, text).pipe(
        Effect.andThen(
          at === undefined
            ? Effect.void
            : news(key, {
                entries: journal(key)
                  .entries.flatMap((entry) =>
                    entry.kind === "message" && entry.from.kind === "person"
                      ? [{ ...entry, at }]
                      : [],
                  )
                  .slice(-1),
              }),
        ),
      ),
    /** Matter made an agent itself, as a fork's: Projects finds it by its key. */
    matterMade: (key: string, descriptor: AgentDescriptor) =>
      Effect.sync(() => void made.set(key, descriptor)),
    /** Matter read the journal again whole, as after its agents restarted, or
     * couldn't open it again: a failure it holds until the agent is opened again. */
    reopened: (
      key: string,
      outcome: AgentJournal | { problem: NonNullable<AgentJournal["failure"]> },
    ) =>
      publish(key, "problem" in outcome ? { ...journal(key), failure: outcome.problem } : outcome, {
        reset: true,
      }),
    /** What reached `key`, as its agent reads each message. */
    told: (key: string) => Effect.map(SubscriptionRef.get(sent), (all) => toldOf(all, key)),
    /** Who Matter is told wrote each message that reached `key` (`from`), once that is `count`. */
    writers: (key: string, count: number) =>
      Effect.map(
        until(sent, (all) => toldOf(all, key).length >= count),
        (all) => all.filter((each) => each.key === key).map((each) => each.from),
      ),
    /** What reached `key`, once that is `count` messages. */
    toldAll: (key: string, count: number) =>
      Effect.map(
        until(sent, (all) => toldOf(all, key).length >= count),
        (all) => toldOf(all, key),
      ),
  };
});
export type ScriptedAgents = Effect.Success<ReturnType<typeof scriptedAgents>>;
