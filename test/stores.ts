// Projects' store as its tests open it: `Store.layer` over `projects.db` in
// a real temporary folder, given the two of Matter's services it reads.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Quark, State } from "@matter/sdk/backend";
import Database from "better-sqlite3";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SubscriptionRef from "effect/SubscriptionRef";
import type { Line } from "../src/journals.js";
import * as rows from "../src/store/rows.js";
import { Store } from "../src/store.js";

/** A folder of the test's own, removed as its scope ends. */
export const temporary = Effect.acquireRelease(
  Effect.promise(() => mkdtemp(join(tmpdir(), "projects-store-"))),
  (folder) => Effect.promise(() => rm(folder, { recursive: true, force: true })),
);

const notTheStores = () => Effect.die(new Error("The store doesn't use this"));

/** Matter's memory state as the store reads it: each change made on a copy
 * of the last, `applying` run before each lands. It only ever keeps the
 * store's member, and the kit has no state for a layer below the quark (as
 * `testPoller` is a poller), so it stands for Matter's, for any member, by a
 * cast: TypeScript can't settle a member's `change` until it knows the member. */
const memory = (applying: Effect.Effect<void>) =>
  (<V>(ref: unknown, initial: V) =>
    Effect.map(SubscriptionRef.make(initial), (held) => ({
      ref,
      get: SubscriptionRef.get(held),
      set: (value: V) => SubscriptionRef.set(held, value),
      change: (change: (draft: V) => void) =>
        Effect.andThen(
          applying,
          SubscriptionRef.update(held, (value) => {
            const draft = structuredClone(value);
            change(draft);
            return draft;
          }),
        ),
      changes: SubscriptionRef.changes(held),
    }))) as unknown as (typeof State.Service)["memory"];

/** What the store is given of Matter: its data folder, and memory state. */
const matter = (dataDir: string, applying: Effect.Effect<void>) =>
  Layer.mergeAll(
    Layer.succeed(State, State.of({ memory: memory(applying), stored: notTheStores })),
    Layer.succeed(
      Quark,
      Quark.of({
        id: "projects",
        dataDir,
        confirm: notTheStores,
        ask: notTheStores,
        pick: notTheStores,
        background: notTheStores,
        allowed: notTheStores,
      }),
    ),
  );

/** The store over `folder`'s `projects.db`, for the scope; `applying` runs
 * before each change of the window's copy lands. */
export const opened = (folder: string, applying: Effect.Effect<void> = Effect.void) =>
  Effect.map(
    Layer.build(Store.layer.pipe(Layer.provide(matter(folder, applying)))),
    Context.get(Store),
  );

/** `projects.db` in `folder` as SQLite reads it, beside the store, closed with the scope. */
export const raw = (folder: string) =>
  Effect.acquireRelease(
    Effect.sync(() => {
      const db = new Database(join(folder, "projects.db"));
      db.pragma("foreign_keys=ON");
      return db;
    }),
    (db) => Effect.sync(() => db.close()),
  );

export const made = {
  id: "p1",
  name: "Apartment",
  folder: "/work/apartment",
  instructions: "Keep costs under 2000.",
};
export const main = { id: "c1", key: "mp1", name: "Reader", engine: "claude" as const };
/** A message waiting for the main agent, under `id`. */
export const waiting = (id: string) => ({ id, text: `Message ${id}` });
export const line = (
  entry: string,
  text: string,
  kind: Line["kind"] = "reply",
  turn = "u1",
): Line => ({ entry, kind, turn, at: 1, author: kind === "reply" ? "Claude" : undefined, text });

/** A store with one project, Apartment, its main agent Reader; `raw`, its
 * file as SQLite reads it, and `committed`, what it holds for the window. */
export const setup = Effect.gen(function* () {
  const folder = yield* temporary;
  const store = yield* opened(folder);
  yield* store.createProject(made, main, 1);
  const db = yield* raw(folder);
  /** What the window draws from, as the database holds it now. */
  const committed = Effect.sync(() => rows.snapshot((sql) => db.prepare(sql)));
  return { folder, store, raw: db, replica: store.state.get, committed };
});
/** Another project like Apartment, under `id`. */
export const anotherProject = (store: Opened, id: string) =>
  store.createProject({ ...made, id, name: id }, { ...main, id: `c${id}`, key: `m${id}` }, 1);
export type Opened = Effect.Success<ReturnType<typeof opened>>;
