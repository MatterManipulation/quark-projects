import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import type { CallAgent } from "@matter/sdk";
import Database from "better-sqlite3";
import * as Cause from "effect/Cause";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Fiber from "effect/Fiber";
import * as Ref from "effect/Ref";
import type { Item, Store as Stored } from "../src/model.js";
import { MATCH_END as E, MATCH_START as S } from "../src/search.js";
import {
  anotherProject,
  line,
  made,
  main,
  opened,
  raw as rawOf,
  setup,
  temporary,
  waiting,
} from "./stores.js";

const project = { ...made, conversation: main.id };
const chats = (store: { readonly conversations: readonly Stored["conversations"][number][] }) =>
  store.conversations.filter((each) => each.kind === "chat");
it.effect("keeps a project with its main agent fixed for life, and publishes what it commits", () =>
  Effect.gen(function* () {
    const { store, raw, replica, committed } = yield* setup;
    expect((yield* replica).projects).toEqual([
      { ...project, items: [], gluons: [], section: null, position: 0 },
    ]);
    expect((yield* replica).conversations).toEqual([
      { kind: "main", ...main, project: "p1", at: 1, paused: false },
    ]);
    for (const change of ["key='other'", "engine='codex'", "main=0"])
      expect(() => raw.prepare(`UPDATE conversations SET ${change} WHERE id='c1'`).run()).toThrow(
        "conversation_fixed",
      );
    expect(() => raw.prepare("DELETE FROM conversations WHERE id='c1'").run()).toThrow(
      "main_stays",
    );
    // One main conversation per project.
    expect(() =>
      raw
        .prepare(
          "INSERT INTO conversations(id,project,key,name,engine,main,titled,budget,person_at,at) VALUES('c9','p1','mp9','Kim','claude',1,1,100,0,0)",
        )
        .run(),
    ).toThrow("UNIQUE");
    // SQL holds names to one line, as the schema does.
    expect(() =>
      raw
        .prepare(
          "INSERT INTO projects(id,name,folder,instructions,at,position) VALUES('p2','Two\nlines','/w','',0,1)",
        )
        .run(),
    ).toThrow("CHECK");
    yield* store.editProject("p1", { instructions: "Ask before signing." });
    expect((yield* replica).projects[0]?.instructions).toBe("Ask before signing.");
    expect(yield* committed).toEqual(yield* replica);
  }),
);

it.effect("keeps one conversation agent per key", () =>
  Effect.gen(function* () {
    const { store } = yield* setup;
    yield* store.createChat({ id: "h1", project: "p1", key: "chath1", engine: "claude" }, 7);
    expect(
      yield* Effect.flip(
        store.createChat({ id: "h2", project: "p1", key: "chath1", engine: "codex" }, 8),
      ),
    ).toMatchObject({ _tag: "PROJECTS_WRITE_FAILED" });
    expect(yield* store.owner("mp1")).toMatchObject({
      kind: "conversation",
      conversation: { kind: "main", id: "c1" },
    });
    expect(yield* store.owner("chath1")).toMatchObject({
      kind: "conversation",
      conversation: { kind: "chat", id: "h1" },
    });
    expect(yield* store.owner("nobody")).toBeUndefined();
  }),
);

it.effect(
  "spends the main agent's budget of 100 automatic messages in a row, then holds them until the person writes or continues",
  () =>
    Effect.gen(function* () {
      const { store, replica } = yield* setup;
      const mainAgent = {
        kind: "conversation" as const,
        conversation: yield* store.conversation("c1"),
      };
      for (let n = 0; n < 100; n++)
        expect(yield* store.queue("c1", waiting(`m${n}`))).toEqual({ held: false });
      expect(yield* store.queue("c1", waiting("late"))).toEqual({ held: true });
      expect((yield* replica).conversations[0]?.paused).toBe(true);
      // What went goes in order; the held one waits.
      expect((yield* store.nextOut(mainAgent))?.id).toBe("m0");
      for (let n = 0; n < 100; n++) yield* store.sent("c1", `m${n}`);
      expect(yield* store.nextOut(mainAgent)).toBeUndefined();
      expect(yield* store.waitingToGo()).toEqual([]);
      // The person's message releases it, once: the same message read again changes nothing.
      expect(yield* store.personWrote("c1", 40)).toBe(true);
      expect((yield* replica).conversations[0]?.paused).toBe(false);
      expect(yield* store.nextOut(mainAgent)).toEqual(waiting("late"));
      expect(yield* store.personWrote("c1", 40)).toBe(false);
      yield* store.sent("c1", "late");
      for (let n = 0; n < 100; n++) yield* store.queue("c1", waiting(`again${n}`));
      expect(yield* store.queue("c1", waiting("held"))).toEqual({ held: true });
      yield* store.continue("c1");
      expect((yield* replica).conversations[0]?.paused).toBe(false);
      expect(yield* store.waitingToGo()).toEqual(["mp1"]);
    }),
);

it.effect(
  "leaves the window's copy as the database is, a write landing while another publishes",
  () =>
    Effect.gen(function* () {
      const folder = yield* temporary;
      const pause = yield* Ref.make<Effect.Effect<void>>(Effect.void);
      const store = yield* opened(folder, Effect.flatten(Ref.getAndSet(pause, Effect.void)));
      yield* store.createProject(made, main, 1);
      // The first write has read what it publishes, and is held before it lands.
      const reached = yield* Deferred.make<void>();
      const release = yield* Deferred.make<void>();
      yield* Ref.set(
        pause,
        Effect.andThen(Deferred.succeed(reached, undefined), Deferred.await(release)),
      );
      const first = yield* Effect.forkScoped(store.editProject("p1", { name: "Flat" }));
      yield* Deferred.await(reached);
      const second = yield* Effect.forkScoped(store.editProject("p1", { name: "Home" }), {
        startImmediately: true,
      });
      yield* Deferred.succeed(release, undefined);
      yield* Fiber.join(first);
      yield* Fiber.join(second);
      const raw = yield* rawOf(folder);
      expect(raw.prepare("SELECT name FROM projects").pluck().all()).toEqual(["Home"]);
      expect((yield* store.state.get).projects.map((each) => each.name)).toEqual(["Home"]);
    }),
);

it.effect("finds main conversations and chats by their words, and forgets a deleted chat's", () =>
  Effect.gen(function* () {
    const { store, committed } = yield* setup;
    yield* store.createChat({ id: "h1", project: "p1", key: "chath1", engine: "claude" }, 5);
    yield* store.renameChat("h1", "Read the lease");
    yield* store.index("p1", "mp1", [line("e1", "Is the deposit refundable?", "message")]);
    yield* store.index("p1", "chath1", [line("e2", "The deposit clause is unusual.")]);
    expect(
      yield* Effect.flip(store.index("p1", "stranger", [line("e3", "deposit")])),
    ).toMatchObject({ _tag: "PROJECTS_WRITE_FAILED" });
    // The person's line has no author at all: the window's answer refuses one that is undefined.
    expect((yield* store.search("depo")).found).toStrictEqual([
      {
        project: "p1",
        chat: "h1",
        title: "Read the lease",
        lines: [{ author: "Claude", text: `The ${S}deposit${E} clause is unusual.` }],
      },
      { project: "p1", lines: [{ text: `Is the ${S}deposit${E} refundable?` }] },
    ]);
    // By each word's start: a piece from inside a word finds no line.
    expect((yield* store.search("posit")).found).toEqual([]);
    expect((yield* store.search("lease")).found).toEqual([
      { project: "p1", chat: "h1", title: "Read the lease", lines: [] },
    ]);
    expect((yield* store.search("apart")).found).toEqual([{ project: "p1", lines: [] }]);
    // What a caller types is words to find, never search syntax.
    expect((yield* store.search('deposit" OR "x')).found).toEqual([]);
    // Read again whole, a journal's lines are what it says now.
    yield* store.reindex("p1", "chath1", [line("e4", "Nothing unusual after all.")]);
    expect((yield* store.search("clause")).found).toEqual([]);
    yield* store.deleteChat("h1");
    expect((yield* store.search("unusual")).found).toEqual([]);
    expect(yield* Effect.flip(store.search("deposit", { project: "p9" }))).toMatchObject({
      _tag: "PROJECT_NOT_FOUND",
      id: "p9",
    });
    yield* store.deleteProject("p1");
    expect((yield* store.search("deposit")).found).toEqual([]);
    expect(yield* committed).toEqual({
      projects: [],
      conversations: [],
      sections: [],
    });
  }),
);

it.effect("finds every conversation for any searcher, ten a page, newest first", () =>
  Effect.gen(function* () {
    const { store } = yield* setup;
    yield* store.index("p1", "mp1", [line("e0", "Survey the rooms", "message")]);
    for (let n = 1; n <= 11; n++) {
      yield* store.createChat(
        { id: `h${n}`, project: "p1", key: `chath${n}`, engine: "claude" },
        10 + n,
      );
      yield* store.renameChat(`h${n}`, `Survey ${n}`);
    }
    const first = yield* store.search("survey");
    expect(first.found.map((each) => each.title ?? "main")).toEqual(
      [11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((n) => `Survey ${n}`),
    );
    expect(first.next).toBe(10);
    expect(
      (yield* store.search("survey", { from: 10 })).found.map((each) => each.title ?? "main"),
    ).toEqual(["Survey 1", "main"]);
  }),
);

it.effect("gives each place on any page its own first five lines, oldest first", () =>
  Effect.gen(function* () {
    const { store } = yield* setup;
    yield* anotherProject(store, "p2");
    // Seven lines a chat, read newest first, 4 and 3 at one time, and an older one that doesn't match.
    const said = (chat: number) => [
      ...[7, 6, 5, 4, 3, 2, 1].map((n) => ({
        ...line(`e${n}`, `Survey ${chat}.${n}`),
        at: n === 4 ? 3 : n,
      })),
      { ...line("e0", "Nothing yet."), at: 0 },
    ];
    for (let n = 1; n <= 12; n++) {
      const project = n % 2 ? "p1" : "p2";
      yield* store.createChat({ id: `h${n}`, project, key: `chath${n}`, engine: "claude" }, 10 + n);
      yield* store.renameChat(`h${n}`, `Room ${n}`);
      yield* store.index(project, `chath${n}`, said(n));
    }
    // Found by its name alone, as new as chat 5: its key puts it first.
    yield* store.createChat({ id: "h13", project: "p1", key: "chath13", engine: "claude" }, 15);
    yield* store.renameChat("h13", "Survey plans");
    yield* store.index("p1", "chath13", [line("e1", "Nothing yet.")]);
    const place = (n: number) => ({
      project: n % 2 ? "p1" : "p2",
      chat: `h${n}`,
      title: `Room ${n}`,
      lines: [1, 2, 4, 3, 5].map((each) => ({
        author: "Claude",
        text: `${S}Survey${E} ${n}.${each}`,
      })),
    });
    const named = { project: "p1", chat: "h13", title: "Survey plans", lines: [] };
    expect(yield* store.search("survey")).toStrictEqual({
      found: [...[12, 11, 10, 9, 8, 7, 6].map(place), named, place(5), place(4)],
      next: 10,
    });
    expect(yield* store.search("survey", { from: 10 })).toStrictEqual({
      found: [3, 2, 1].map(place),
    });
    expect(yield* store.search("survey", { project: "p1", from: 1 })).toStrictEqual({
      found: [place(9), place(7), named, place(5), place(3), place(1)],
    });
    expect(yield* store.search("survey", { project: "p2" })).toStrictEqual({
      found: [12, 10, 8, 6, 4, 2].map(place),
    });
  }),
);

it.effect(
  "reads a journal again without writing what it already holds, and takes what changed",
  () =>
    Effect.gen(function* () {
      const { store, raw } = yield* setup;
      const rows = () => raw.prepare("SELECT id, text FROM lines ORDER BY id").all();
      const lines = [line("e1", "The deposit is unusual."), line("e2", "So is the term.")];
      yield* store.reindex("p1", main.key, lines);
      // A later line of another agent's, so lines written again would take new ids.
      yield* store.createChat({ id: "h1", project: "p1", key: "chath1", engine: "claude" }, 5);
      yield* store.renameChat("h1", "Read the lease");
      yield* store.index("p1", "chath1", [line("e3", "Done.")]);
      const first = rows();
      yield* store.reindex("p1", main.key, lines);
      expect(rows()).toEqual(first);
      yield* store.reindex("p1", main.key, [
        line("e1", "The deposit is unusual."),
        line("e2", "It's fine."),
      ]);
      expect(rows()).not.toEqual(first);
      expect((yield* store.search("fine")).found).toHaveLength(1);
    }),
);

it.effect(
  "keeps one item per address, the same address again taking its new title, up to the project's limit",
  () =>
    Effect.gen(function* () {
      const { store, raw, replica } = yield* setup;
      const link = { kind: "link" as const, url: "https://example.com/lease" };
      yield* store.addItems("p1", [link]);
      yield* store.addItems("p1", [{ ...link, title: "Lease" }]);
      yield* store.addItems("p1", [{ kind: "file", path: "/work/plan.pdf" }]);
      expect((yield* replica).projects[0]?.items).toEqual([
        { ...link, title: "Lease" },
        { kind: "file", path: "/work/plan.pdf" },
      ]);
      yield* store.removeItem("p1", link);
      expect(yield* Effect.flip(store.removeItem("p1", link))).toMatchObject({
        _tag: "ITEM_GONE",
      });
      expect(() =>
        raw.prepare("INSERT INTO items(project,kind,address) VALUES('p1','text','hello')").run(),
      ).toThrow("CHECK");
      expect(() =>
        raw
          .prepare(
            "INSERT INTO items(project,kind,address,title) VALUES('p1','link','https://a.b','Two\nlines')",
          )
          .run(),
      ).toThrow("CHECK");
      for (let n = 1; n < 20; n++)
        yield* store.addItems("p1", [{ kind: "file", path: `/work/${n}` }]);
      // What fits of what is added together is kept.
      yield* store.removeItem("p1", { kind: "file", path: "/work/19" });
      expect(yield* store.addItems("p1", [{ kind: "file", path: "/work/19" }, link])).toBe(false);
      expect((yield* replica).projects[0]?.items).toHaveLength(20);
      expect(() =>
        raw
          .prepare("INSERT INTO items(project,kind,address) VALUES('p1','link','https://c.d')")
          .run(),
      ).toThrow("item_limit");
      // The one already there takes its new title, at the limit too.
      yield* store.addItems("p1", [{ kind: "file", path: "/work/1", title: "One" }]);
      expect((yield* replica).projects[0]?.items).toContainEqual({
        kind: "file",
        path: "/work/1",
        title: "One",
      });
    }),
);

it.effect(
  "keeps chats beside the main conversation: untitled until their first message or the person names them, each with its own budget, deleted with their agent",
  () =>
    Effect.gen(function* () {
      const { store, replica, committed } = yield* setup;
      yield* store.createChat({ id: "h1", project: "p1", key: "chath1", engine: "codex" }, 7);
      expect(chats(yield* replica)).toEqual([
        {
          kind: "chat",
          id: "h1",
          project: "p1",
          key: "chath1",
          name: "New chat",
          titled: false,
          engine: "codex",
          at: 7,
          paused: false,
        },
      ]);
      expect(yield* store.untitledChat("p1")).toBe("h1");
      expect(yield* store.titleChat("h1", "Kitchen budget")).toBe(true);
      expect(yield* store.titleChat("h1", "Something later")).toBe(false);
      yield* store.renameChat("h1", "Kitchen");
      expect(chats(yield* replica)[0]).toMatchObject({ name: "Kitchen", titled: true });
      expect(yield* store.untitledChat("p1")).toBeUndefined();
      // Its budget is its own: the main conversation's spent leaves the chat's whole.
      for (let n = 0; n < 100; n++) yield* store.queue("c1", waiting(`m${n}`));
      expect(yield* store.queue("c1", waiting("late"))).toEqual({ held: true });
      expect(yield* store.queue("h1", waiting("chat"))).toEqual({ held: false });
      expect(chats(yield* replica)[0]?.paused).toBe(false);
      yield* store.index("p1", "chath1", [line("e9", "Oak cabinets", "message")]);
      expect((yield* store.search("oak")).found).toEqual([
        {
          project: "p1",
          chat: "h1",
          title: "Kitchen",
          lines: [{ author: undefined, text: `${S}Oak${E} cabinets` }],
        },
      ]);
      expect((yield* store.search("kitch")).found).toEqual([
        { project: "p1", chat: "h1", title: "Kitchen", lines: [] },
      ]);
      yield* store.deleteChat("h1");
      expect(chats(yield* replica)).toEqual([]);
      expect((yield* store.search("oak")).found).toEqual([]);
      // A project goes whole, its main conversation with it.
      yield* store.deleteProject("p1");
      expect(yield* committed).toEqual({
        projects: [],
        conversations: [],
        sections: [],
      });
    }),
);

it.effect("keeps a chat pinned or archived, never both, from when the person did it", () =>
  Effect.gen(function* () {
    const { store, replica, committed } = yield* setup;
    yield* store.createChat({ id: "h1", project: "p1", key: "chath1", engine: "claude" }, 7);
    yield* store.keep({ kind: "chat", id: "h1" }, "pinned", 20);
    expect(chats(yield* replica)[0]?.kept).toEqual({ as: "pinned", at: 20 });
    // Pinned again, it keeps its place in the order pinned.
    yield* store.keep({ kind: "chat", id: "h1" }, "pinned", 30);
    expect(chats(yield* replica)[0]?.kept).toEqual({ as: "pinned", at: 20 });
    // Archived, it's no longer pinned; brought back, it's among the rest.
    yield* store.keep({ kind: "chat", id: "h1" }, "archived", 40);
    expect(chats(yield* replica)[0]?.kept).toEqual({ as: "archived", at: 40 });
    yield* store.keep({ kind: "chat", id: "h1" }, null, 50);
    expect(chats(yield* replica)[0]?.kept).toBeUndefined();
    expect(yield* committed).toEqual(yield* replica);
    // The main conversation is the project's own row: it's never kept.
    expect(yield* Effect.flip(store.keep({ kind: "chat", id: "c1" }, "pinned", 65))).toMatchObject({
      _tag: "CHAT_NOT_FOUND",
      id: "c1",
    });
  }),
);

it.effect(
  "brings back for good what the person archived as anything reaches it, its agent works or the person writes, and files nothing away itself",
  () =>
    Effect.gen(function* () {
      const { store, replica, committed } = yield* setup;
      yield* store.createChat({ id: "h1", project: "p1", key: "chath1", engine: "claude" }, 7);
      const kept = (id: string) =>
        Effect.map(replica, (now) => {
          const found = now.conversations.find((each) => each.id === id);
          return found && "kept" in found ? found.kept : undefined;
        });
      const archive = (kind: "chat", id: string) =>
        Effect.gen(function* () {
          yield* store.keep({ kind, id }, "archived", 10);
          expect(yield* kept(id)).toEqual({ as: "archived", at: 10 });
        });
      yield* archive("chat", "h1");
      yield* store.queue("h1", waiting("w1"));
      expect(yield* kept("h1")).toBeUndefined();
      yield* archive("chat", "h1");
      yield* store.workedOn("h1");
      expect(yield* kept("h1")).toBeUndefined();
      yield* archive("chat", "h1");
      expect(yield* store.personWrote("h1", 40)).toBe(true);
      expect(yield* kept("h1")).toBeUndefined();
      // The same message read again is no new one.
      yield* archive("chat", "h1");
      expect(yield* store.personWrote("h1", 40)).toBe(false);
      expect(yield* kept("h1")).toEqual({ as: "archived", at: 10 });
      expect(yield* committed).toEqual(yield* replica);
    }),
);

it.effect("keeps its write-ahead files as private as the database", () =>
  Effect.gen(function* () {
    if (process.platform === "win32") return;
    const { store, folder } = yield* setup;
    yield* store.createChat({ id: "h1", project: "p1", key: "chath1", engine: "claude" }, 7);
    for (const name of ["projects.db", "projects.db-wal", "projects.db-shm"])
      expect((statSync(join(folder, name)).mode & 0o777).toString(8), name).toBe("600");
  }),
);

it.effect("reads a row the model doesn't hold as a coded read failure, losing nothing of it", () =>
  Effect.gen(function* () {
    const { store, raw } = yield* setup;
    raw
      .prepare(
        "INSERT INTO conversations(id,project,key,name,engine,main,titled,budget,person_at,at) VALUES('bad','p1','bad','Bad','cursor',0,1,0,0,9)",
      )
      .run();
    expect(yield* Effect.flip(store.conversationsOf("p1"))).toMatchObject({
      _tag: "PROJECTS_READ_FAILED",
    });
    expect(raw.prepare("SELECT engine FROM conversations WHERE id='bad'").pluck().get()).toBe(
      "cursor",
    );
  }),
);

it.effect(
  "undoes a write a bug of its own cuts short, and lets it die as a bug, not as the data's failure",
  () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      // A bug of Projects' own, thrown once the write began.
      const bug: Item = {
        kind: "file",
        path: "/work/apartment/plan.pdf",
        get title(): string {
          throw new TypeError("No title");
        },
      };
      const exit = yield* Effect.exit(store.addItems("p1", [bug]));
      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause) && !Cause.hasFails(exit.cause)).toBe(
        true,
      );
      yield* store.addItems("p1", [{ kind: "link", url: "https://example.com" }]);
      expect((yield* store.project("p1")).items).toEqual([
        { kind: "link", url: "https://example.com" },
      ]);
    }),
);

it.effect(
  "keeps each waiting message's writer apart across a restart: Matter's agent, an agent outside Matter with no name, another quark's agent",
  () =>
    Effect.gen(function* () {
      const { folder, store } = yield* setup;
      const writers: readonly CallAgent[] = [
        { kind: "matter", id: "agent-matter", name: "Matter", access: "decides" },
        { kind: "outside", id: "agent-out", session: "s1", access: "asks" },
        {
          kind: "quark",
          id: "agent-code",
          quark: { id: "code", title: "Code" },
          name: "Fix login",
          access: "own",
        },
      ];
      for (const [n, from] of writers.entries())
        yield* store.queue("c1", { id: `m${n}`, text: `Message ${n}`, from });
      const reopened = yield* Effect.scoped(
        Effect.gen(function* () {
          const again = yield* opened(folder);
          const owner = yield* again.owner(main.key);
          if (!owner) throw new Error("No main agent");
          const out: unknown[] = [];
          for (let n = 0; n < writers.length; n++) {
            const next = yield* again.nextOut(owner);
            out.push(next);
            if (next) yield* again.sent("c1", next.id);
          }
          return out;
        }),
      );
      // Each with its own writer, whole: the nameless one has no name, not an empty one.
      expect(reopened).toStrictEqual(
        writers.map((from, n) => ({ id: `m${n}`, text: `Message ${n}`, from })),
      );
    }),
);

/** A `projects.db` in a folder of its own, as `make` leaves it. */
const fileOf = (make: (db: Database.Database) => void) =>
  Effect.gen(function* () {
    const folder = yield* temporary;
    const db = new Database(join(folder, "projects.db"));
    make(db);
    db.close();
    return folder;
  });
/** Copy a live writer's files, so the copy has committed WAL frames without
 * a clean close/checkpoint. Closing the source later cannot change the copy. */
const crashedCopy = (source: string, sharedIndex = true) =>
  Effect.gen(function* () {
    const folder = yield* temporary;
    for (const name of [
      "projects.db",
      "projects.db-wal",
      ...(sharedIndex ? ["projects.db-shm"] : []),
    ]) {
      copyFileSync(join(source, name), join(folder, name));
      if (process.platform !== "win32") chmodSync(join(folder, name), 0o640);
    }
    expect(statSync(join(folder, "projects.db-wal")).size).toBeGreaterThan(32);
    return folder;
  });
const dataIn = (folder: string, includeShm = true) =>
  readdirSync(folder)
    .filter((name) => includeShm || name !== "projects.db-shm")
    .sort()
    .map((name) => ({
      name,
      hash: createHash("sha256")
        .update(readFileSync(join(folder, name)))
        .digest("hex"),
    }));

it.effect("refuses v4 with WAL and SHM and preserves database and log hashes", () =>
  Effect.gen(function* () {
    const source = yield* temporary;
    const writer = yield* rawOf(source);
    writer.pragma("journal_mode = WAL");
    writer.pragma("wal_autocheckpoint = 0");
    writer.exec(
      "CREATE TABLE held(value TEXT); PRAGMA user_version = 4; INSERT INTO held VALUES('in WAL')",
    );
    const folder = yield* crashedCopy(source);
    writeFileSync(join(folder, "keep.txt"), "the person's other file", { mode: 0o604 });
    const before = dataIn(folder, false);
    expect(yield* Effect.flip(Effect.scoped(opened(folder)))).toMatchObject({
      _tag: "PROJECTS_FORMAT_UNSUPPORTED",
      format: { kind: "unknown", version: 4 },
    });
    expect(dataIn(folder, false)).toEqual(before);
    expect(readFileSync(join(folder, "keep.txt"), "utf8")).toBe("the person's other file");
  }),
);

it.effect("refuses v4 with WAL only and preserves database and log hashes", () =>
  Effect.gen(function* () {
    const source = yield* temporary;
    const writer = yield* rawOf(source);
    writer.pragma("journal_mode = WAL");
    writer.exec(
      "CREATE TABLE held(value TEXT); PRAGMA user_version = 4; INSERT INTO held VALUES('in WAL')",
    );
    const folder = yield* crashedCopy(source, false);
    const before = dataIn(folder, false);
    expect(yield* Effect.flip(Effect.scoped(opened(folder)))).toMatchObject({
      _tag: "PROJECTS_FORMAT_UNSUPPORTED",
      format: { kind: "unknown", version: 4 },
    });
    expect(dataIn(folder, false)).toEqual(before);
  }),
);

it.effect(
  "opens a current crashed store through its WAL, preserving its projects, chats and search lines",
  () =>
    Effect.gen(function* () {
      const { store, folder: source } = yield* setup;
      yield* store.createChat({ id: "h1", project: "p1", key: "chath1", engine: "claude" }, 7);
      yield* store.renameChat("h1", "Kitchen");
      yield* store.index("p1", "chath1", [line("e1", "Walheld cabinets")]);
      const folder = yield* crashedCopy(source);
      const recovered = yield* opened(folder);
      expect((yield* recovered.state.get).projects).toEqual((yield* store.state.get).projects);
      expect((yield* recovered.state.get).conversations).toEqual(
        (yield* store.state.get).conversations,
      );
      expect((yield* recovered.search("walheld")).found).toEqual([
        {
          project: "p1",
          chat: "h1",
          title: "Kitchen",
          lines: [{ author: "Claude", text: `${S}Walheld${E} cabinets` }],
        },
      ]);
    }),
);

it.effect.each(["zero-length", "unnumbered empty"])("initializes an existing %s file", (kind) =>
  Effect.gen(function* () {
    const folder = yield* fileOf((db) => {
      if (kind === "unnumbered empty") db.pragma("user_version = 0");
    });
    const store = yield* opened(folder);
    yield* store.createProject(made, main, 1);
    expect((yield* store.project("p1")).name).toBe(made.name);
  }),
);

it.effect.each(["no WAL", "empty WAL"])(
  "refuses a closed v4 store with %s and preserves every file and its hash",
  (wal) =>
    Effect.gen(function* () {
      const folder = yield* fileOf((db) => {
        db.pragma("journal_mode=WAL");
        db.exec(
          "CREATE TABLE held(value TEXT); PRAGMA user_version=4; INSERT INTO held VALUES('checkpointed')",
        );
      });
      if (wal === "empty WAL") writeFileSync(join(folder, "projects.db-wal"), "");
      const before = dataIn(folder);
      expect(yield* Effect.flip(Effect.scoped(opened(folder)))).toMatchObject({
        _tag: "PROJECTS_FORMAT_UNSUPPORTED",
        format: { kind: "unknown", version: 4 },
      });
      expect(dataIn(folder)).toEqual(before);
    }),
);

it.effect.each([
  {
    object: "extra_search_delete trigger",
    sql: "CREATE TRIGGER extra_search_delete AFTER DELETE ON projects BEGIN SELECT 1; END",
  },
  {
    object: "extra table with a search-like name",
    sql: "CREATE TABLE line_search_extra(value TEXT)",
  },
  { object: "extra index", sql: "CREATE INDEX extra_search_index ON projects(folder)" },
  { object: "extra view", sql: "CREATE VIEW extra_search_view AS SELECT id FROM projects" },
  {
    object: "changed trigger",
    sql: "DROP TRIGGER chat_delete; CREATE TRIGGER chat_delete AFTER DELETE ON conversations BEGIN SELECT 1; END",
  },
  {
    object: "changed index",
    sql: "DROP INDEX one_main; CREATE UNIQUE INDEX one_main ON conversations(project) WHERE main = 0",
  },
  {
    object: "extra index on an FTS shadow table",
    sql: "CREATE INDEX extra_search_shadow ON line_search_data(block)",
  },
])("refuses a current store with $object and preserves its database file bytes", ({ sql }) =>
  Effect.gen(function* () {
    const folder = yield* temporary;
    yield* Effect.scoped(opened(folder));
    yield* Effect.scoped(
      Effect.gen(function* () {
        const db = yield* rawOf(folder);
        db.exec(sql);
      }),
    );
    const before = dataIn(folder, false);
    expect(yield* Effect.flip(Effect.scoped(opened(folder)))).toMatchObject({
      _tag: "PROJECTS_FORMAT_UNSUPPORTED",
      format: { kind: "noncanonical", version: 6 },
    });
    expect(dataIn(folder, false)).toEqual(expect.arrayContaining(before));
  }),
);

it.effect(
  "accepts the canonical schema fresh and after rows and all three search indexes were used",
  () =>
    Effect.gen(function* () {
      const folder = yield* temporary;
      yield* Effect.scoped(opened(folder));
      const before = yield* Effect.scoped(
        Effect.gen(function* () {
          const store = yield* opened(folder);
          yield* store.createProject(made, main, 1);
          yield* store.createChat({ id: "h1", project: "p1", key: "chath1", engine: "claude" }, 7);
          yield* store.renameChat("h1", "Kitchen");
          yield* store.index("p1", "chath1", [line("e1", "Walheld cabinets")]);
          for (const query of ["apartment", "kitchen", "walheld"])
            expect((yield* store.search(query)).found).toHaveLength(1);
          return yield* store.state.get;
        }),
      );
      const reopened = yield* opened(folder);
      expect(yield* reopened.state.get).toEqual(before);
      for (const query of ["apartment", "kitchen", "walheld"])
        expect((yield* reopened.search(query)).found).toHaveLength(1);
    }),
);

it.effect(
  "refuses to start on data this Projects can't read and preserves the database file bytes",
  () =>
    Effect.gen(function* () {
      const early = yield* temporary;
      yield* Effect.scoped(opened(early));
      const unbuilt = new Database(join(early, "projects.db"));
      unbuilt.exec("ALTER TABLE conversations DROP COLUMN forked");
      unbuilt.close();
      const older = yield* fileOf((db) => {
        db.exec("CREATE TABLE projects(id TEXT)");
        db.pragma("user_version = 5");
      });
      const newer = yield* fileOf((db) => {
        db.exec("CREATE TABLE projects(id TEXT)");
        db.pragma("user_version = 7");
      });
      const cases = [
        {
          folder: early,
          format: { kind: "noncanonical", version: 6 },
          message: "Projects' saved data doesn't match this version and isn't converted.",
          guidance:
            "Remove Projects with “Also delete its data” selected, then install it again to start with empty data.",
        },
        {
          folder: older,
          format: { kind: "unknown", version: 5 },
          message: "Projects' saved data doesn't match this version and isn't converted.",
          guidance:
            "Remove Projects with “Also delete its data” selected, then install it again to start with empty data.",
        },
        {
          folder: newer,
          format: { kind: "unknown", version: 7 },
          message: "Projects' saved data doesn't match this version and isn't converted.",
          guidance:
            "Remove Projects with “Also delete its data” selected, then install it again to start with empty data.",
        },
      ];
      for (const { folder, ...words } of cases) {
        const before = readFileSync(join(folder, "projects.db"));
        const refused = yield* Effect.flip(Effect.scoped(opened(folder)));
        expect(refused).toMatchObject({
          _tag: "PROJECTS_FORMAT_UNSUPPORTED",
          file: join(folder, "projects.db"),
          ...words,
        });
        expect(refused.agentGuidance).toContain(join(folder, "projects.db"));
        expect(refused.agentGuidance).toContain("SQLite");
        expect(readFileSync(join(folder, "projects.db"))).toEqual(before);
      }
    }),
);

it.effect("fails to start, coded, on a file that isn't a database and preserves its bytes", () =>
  Effect.gen(function* () {
    const folder = yield* temporary;
    const file = join(folder, "projects.db");
    const bytes = "not a database, but someone's words".repeat(10);
    writeFileSync(file, bytes);
    expect(yield* Effect.flip(Effect.scoped(opened(folder)))).toMatchObject({
      _tag: "PROJECTS_OPEN_FAILED",
      file,
      message: "Projects couldn't open its data.",
      guidance: "Ask an agent to look into it.",
    });
    expect(readFileSync(file, "utf8")).toBe(bytes);
  }),
);

it.effect(
  "answers the conversations written to since a time, by the person as their journal said or as made, never an archived one",
  () =>
    Effect.gen(function* () {
      const { store } = yield* setup;
      yield* store.createChat({ id: "h1", project: "p1", key: "chath1", engine: "claude" }, 7);
      yield* store.createChat({ id: "h2", project: "p1", key: "chath2", engine: "claude" }, 8);
      expect(yield* store.writtenSince(7)).toEqual(["h1", "h2"]);
      expect(yield* store.writtenSince(9)).toEqual([]);
      // The person writes in the main conversation later: it counts from then.
      yield* store.personWrote("c1", 50);
      expect(yield* store.writtenSince(9)).toEqual(["c1"]);
      // An archived chat isn't answered, however recently written.
      yield* store.personWrote("h2", 60);
      yield* store.keep({ kind: "chat", id: "h2" }, "archived", 61);
      expect(yield* store.writtenSince(9)).toEqual(["c1"]);
    }),
);
