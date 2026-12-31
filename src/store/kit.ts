// What every part of the store is made with: reads and writes as Effects
// over one SQLite connection, each write one transaction, and the window's
// copy of what a write changed published once it commits.
import type { QuarkState } from "@matter/sdk/backend";
import Database from "better-sqlite3";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import { ProjectsReadFailed, ProjectsWriteFailed } from "../errors.js";
import type { Project } from "../model.js";
import type { projectsService } from "../service.js";
import * as rows from "./rows.js";

export type Publication = { project: string } | "sections" | "order";

/** A write's answer, and what it changed for the window, if anything. */
export interface Written<A> {
  readonly value: A;
  readonly publish: Publication | undefined;
}
export const done = <A>(value: A, publish?: Publication): Result.Result<Written<A>, never> =>
  Result.succeed({ value, publish });

type StorageFailed = ProjectsReadFailed | ProjectsWriteFailed;

/** What `read` found, or the failure for what isn't there. */
export const found = <A, E, F>(
  read: Effect.Effect<A | undefined, E>,
  absent: () => F,
): Effect.Effect<A, E | F> =>
  Effect.flatMap(read, (value) =>
    value === undefined ? Effect.fail(absent()) : Effect.succeed(value),
  );

export interface Kit {
  readonly prepare: rows.Prepare;
  /** Reads; SQLite's failure, or a row the model doesn't hold, fails it. */
  readonly read: <A>(work: () => A) => Effect.Effect<A, ProjectsReadFailed>;
  /** One transaction: a body that fails changes nothing; one that succeeds
   * commits, then publishes what it says it changed. */
  readonly write: <R extends Result.Result<Written<unknown>, unknown>>(
    body: () => R,
  ) => Effect.Effect<ValueOf<R>, FailureOf<R> | StorageFailed>;
}
// A body answers `done(…)` on some paths and `Result.fail(…)` on others: its
// value is the first's, its failures the others'.
type ValueOf<R> =
  R extends Result.Result<infer S, unknown>
    ? [S] extends [never]
      ? never
      : S extends Written<infer A>
        ? A
        : never
    : never;
type FailureOf<R> = R extends Result.Result<unknown, infer E> ? E : never;

type State = QuarkState<typeof projectsService.state>;

/** A project's row as a draft of the window's copy takes it: a draft's lists are its own. */
const drafted = (project: Project) => ({
  ...project,
  items: [...project.items],
  gluons: [...project.gluons],
});

/** Puts `rows` in a draft's `list`, each where it was, a new one last, and
 * takes out what is `ours` and no longer among them. Field by field: what is
 * assigned is sent to every window, a list replaced whole as all it holds. */
const settle = <Row extends { readonly id: string }>(
  list: Row[],
  rows: readonly Row[],
  ours: (row: Row) => boolean,
) => {
  const left = new Map(rows.map((row) => [row.id, row]));
  for (let at = list.length - 1; at >= 0; at--) {
    const was = list[at];
    if (!was || !ours(was)) continue;
    const now = left.get(was.id);
    if (now) {
      for (const field of Object.keys(was)) if (!(field in now)) Reflect.deleteProperty(was, field);
      Object.assign(was, now);
    } else list.splice(at, 1);
    left.delete(was.id);
  }
  list.push(...left.values());
};

/** `work`'s value. What SQLite throws, or a row's decoding refuses, fails it
 * as `failed`; anything else thrown is a bug of Projects' own, a defect. */
const attempt = <A, E>(work: () => A, failed: (cause: unknown) => E): Effect.Effect<A, E> =>
  Effect.suspend(() => {
    try {
      return Effect.succeed(work());
    } catch (cause) {
      return cause instanceof Database.SqliteError || Schema.isSchemaError(cause)
        ? Effect.fail(failed(cause))
        : Effect.die(cause);
    }
  });

/** How the store reads `db`, before and after it has a window to publish to. */
export function makeReader(db: Database.Database, file: string): Reader {
  // Preparing a statement compiles its SQL: each is prepared once for the run.
  const statements = new Map<string, Database.Statement>();
  return {
    prepare(sql) {
      const known = statements.get(sql);
      if (known) return known;
      const statement = db.prepare(sql);
      statements.set(sql, statement);
      return statement;
    },
    read: (work) => attempt(work, (cause) => new ProjectsReadFailed({ file, cause })),
  };
}

type Reader = Pick<Kit, "prepare" | "read">;

// What the window reads again of each publication.

/** The sections again, and with "order" where every project sits. */
const publishSections = ({ prepare, read }: Reader, state: State, order: boolean) =>
  Effect.gen(function* () {
    const now = yield* read(() => ({
      projects: order ? rows.projects(prepare) : undefined,
      sections: rows.sections(prepare),
    }));
    yield* state.change((draft) => {
      if (now.projects) settle(draft.projects, now.projects.map(drafted), () => true);
      draft.sections = now.sections;
    });
  });

const publishProject = ({ prepare, read }: Reader, state: State, id: string) =>
  Effect.gen(function* () {
    const now = yield* read(() => {
      const project = rows.project(prepare, id);
      return {
        project,
        conversations: project ? rows.conversationsOf(prepare, id) : [],
        sections: rows.sections(prepare),
      };
    });
    yield* state.change((draft) => {
      settle(draft.projects, now.project ? [drafted(now.project)] : [], (each) => each.id === id);
      settle(draft.conversations, now.conversations, (each) => each.project === id);
      draft.sections = now.sections;
    });
  });
const publish = (reader: Reader, state: State, publication: Publication) =>
  publication === "sections" || publication === "order"
    ? publishSections(reader, state, publication === "order")
    : publishProject(reader, state, publication.project);

/** `body` in one transaction: committed when it succeeds, rolled back when it
 * fails or throws. */
const transact = <A, E>(db: Database.Database, file: string, body: () => Result.Result<A, E>) =>
  attempt(
    () => {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = body();
        db.exec(Result.isSuccess(result) ? "COMMIT" : "ROLLBACK");
        return result;
      } catch (cause) {
        // SQLite ends the transaction itself after some failures.
        if (db.inTransaction) db.exec("ROLLBACK");
        throw cause;
      }
    },
    (cause) => new ProjectsWriteFailed({ file, cause }),
  ).pipe(Effect.flatMap(Effect.fromResult));

export function makeKit(db: Database.Database, file: string, reader: Reader, state: State): Kit {
  // One write at a time, from BEGIN to its publication applied: a write
  // committing between another's publication read and its apply would leave
  // the window's copy behind the database.
  const permit = Semaphore.makeUnsafe(1);
  const write = <A, E>(body: () => Result.Result<Written<A>, E>) =>
    transact(db, file, body).pipe(
      Effect.tap((written) =>
        written.publish ? publish(reader, state, written.publish) : Effect.void,
      ),
      Effect.map((written) => written.value),
      // What committed is published: a call that ends between them leaves the window stale.
      Effect.uninterruptible,
      permit.withPermit,
    );
  // `Kit["write"]` reads a body's value and failures off each path it answers
  // by, where TypeScript infers one failure for all: the same function.
  return { ...reader, write: write as Kit["write"] };
}
