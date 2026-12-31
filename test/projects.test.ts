// A project as the person and its agents change it: its instructions, files,
// links and gluons, which reach every agent of it, and its names.
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { expect, it } from "@effect/vitest";
import { CONTEXT_LIMITS, type GluonRef, gluonLines } from "@matter/sdk";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as TestClock from "effect/testing/TestClock";
import {
  GLUONS_PER_PROJECT,
  INSTRUCTIONS_CHARS,
  ITEMS_AT_ONCE,
  ITEMS_PER_PROJECT,
  NAME_CHARS,
} from "../src/model.js";
import { projectsService, projectTools } from "../src/service.js";
import { from, run, setup } from "./harness.js";
import { idle, turnEnd } from "./scripted-agents.js";

const session = (id: string, title: string): GluonRef => ({
  quark: { id: "code", installation: "i-code", title: "Code" },
  kind: "session",
  id,
  title,
});
const checkout = session("s1", "Checkout");
const release = session("s2", "Release");

const allOpen = Effect.gen(function* () {
  const running = yield* setup();
  const { chat } = yield* running.chat(running.project.id);
  return { ...running, keys: [running.main.key, chat.key] };
});

it.effect(
  "gives every open agent of the project the person's new instructions in place of the old, starting no turn",
  () =>
    Effect.gen(function* () {
      const { agents, keys, project, quark } = yield* allOpen;
      for (const key of keys)
        expect(agents.made.get(key)?.instructions).toContain("Keep costs under 2000.");
      const sent = (yield* SubscriptionRef.get(agents.sent)).length;
      yield* quark.call(projectsService.setInstructions, {
        project: project.id,
        instructions: "Ask before signing.",
      });
      for (const key of keys) {
        expect(agents.made.get(key)?.instructions).toContain("Ask before signing.");
        expect(agents.made.get(key)?.instructions).not.toContain("Keep costs under 2000.");
      }
      expect(yield* SubscriptionRef.get(agents.sent)).toHaveLength(sent);
    }),
);

it.effect(
  "gives every open agent of the project an agent's new instructions in place of the old, starting no turn, the old in its answer",
  () =>
    Effect.gen(function* () {
      const { agents, asMain, keys, project } = yield* allOpen;
      const sent = (yield* SubscriptionRef.get(agents.sent)).length;
      expect(
        yield* asMain.call(projectTools.editProject, {
          project: project.id,
          instructions: "Metric units only.",
        }),
      ).toMatchObject({ replaced: "Keep costs under 2000." });
      for (const key of keys) {
        expect(agents.made.get(key)?.instructions).toContain("Metric units only.");
        expect(agents.made.get(key)?.instructions).not.toContain("Keep costs under 2000.");
      }
      expect(yield* SubscriptionRef.get(agents.sent)).toHaveLength(sent);
    }),
);

it.effect(
  "tells the agents once of what is added together, one that can't be leaving the rest",
  () =>
    Effect.gen(function* () {
      const { agents, main, project, quark } = yield* setup();
      const link = (n: number) => ({ kind: "link" as const, url: `https://example.com/${n}` });
      const missing = join(quark.dataDir, "missing.pdf");
      expect(
        yield* Effect.flip(
          quark.call(projectsService.addItems, {
            project: project.id,
            items: [link(1), { kind: "file", path: missing }, link(2), link(3)],
          }),
        ),
      ).toMatchObject({ _tag: "ITEM_FILE_MISSING", path: missing });
      expect((yield* quark.read(projectsService.state)).projects[0]?.items).toEqual(
        [1, 2, 3].map(link),
      );
      const told = agents.opens.filter((each) =>
        each.descriptor.instructions?.includes("example.com"),
      );
      expect(told.map((each) => each.key)).toEqual([main.key]);
      expect(agents.made.get(main.key)?.instructions).toContain("https://example.com/3");
    }),
);

const links = (count: number) =>
  Array.from({ length: count }, (_, n) => ({
    kind: "link" as const,
    url: `https://example.com/${n}`,
  }));

// Fails if the call's end, as the person opens another project, ends the work:
// files kept, and an agent never told of them.
it.effect("tells every agent of what is added though the person leaves meanwhile", () =>
  Effect.gen(function* () {
    const { agents, main, project, quark, chat: newChat } = yield* setup();
    const { chat } = yield* newChat(project.id, "Lease");
    yield* TestClock.adjust("25 hours");
    yield* quark.restart;
    // Its main conversation shown, its chat closed: told once the open one is.
    yield* quark.call(projectsService.openConversation, { conversation: main.id });
    const held = yield* agents.holdOpen(main.key);
    const adding = yield* Effect.forkChild(
      quark.call(projectsService.addItems, { project: project.id, items: links(2) }),
    );
    yield* Deferred.await(held.reached);
    yield* Fiber.interrupt(adding);
    yield* Deferred.succeed(held.release, undefined);
    for (const key of [main.key, chat.key])
      yield* agents.madeAs(
        key,
        (made) => made?.instructions?.includes("https://example.com/1") === true,
      );
  }),
);

// Fails if adding can't be ended: Matter waits for it, and stops Projects by force.
it.effect("stops while an agent is told of what was added, which is kept", () =>
  Effect.gen(function* () {
    const { agents, main, project, quark, store } = yield* setup();
    const held = yield* agents.holdOpen(main.key);
    yield* Effect.forkChild(
      quark.call(projectsService.addItems, { project: project.id, items: links(2) }),
    );
    yield* Deferred.await(held.reached);
    yield* quark.restart;
    expect((yield* store).projects[0]?.items).toEqual(links(2));
    yield* Deferred.succeed(held.release, undefined);
    yield* quark.call(projectsService.openConversation, { conversation: main.id });
    expect(agents.made.get(main.key)?.instructions).toContain("https://example.com/1");
  }),
);

it.effect("keeps what fits of more than a project holds, saying why the rest isn't", () =>
  Effect.gen(function* () {
    const { agents, main, project, quark, store } = yield* setup();
    const items = links(ITEMS_AT_ONCE);
    const add = (to: string) =>
      Effect.flip(quark.call(projectsService.addItems, { project: to, items }));
    expect(yield* add(project.id)).toMatchObject({ _tag: "ITEM_LIMIT" });
    expect((yield* store).projects[0]?.items).toEqual(links(ITEMS_PER_PROJECT));
    expect(agents.made.get(main.key)?.instructions).toContain("…and 10 more");
    expect(yield* add("gone")).toMatchObject({ _tag: "PROJECT_NOT_FOUND" });
  }),
);

it.effect(
  "points every agent of the project to its files and links through its instructions, starting no turn",
  () =>
    Effect.gen(function* () {
      const { agents, asMain, main, project, quark, chat: newChat } = yield* setup();
      const { chat: other } = yield* newChat(project.id, "Lease");
      const sent = (yield* SubscriptionRef.get(agents.sent)).length;
      yield* quark.call(projectsService.addItems, {
        project: project.id,
        items: [{ kind: "link", url: "https://example.com/lease", title: "Lease" }],
      });
      for (const key of [main.key, other.key])
        expect(agents.made.get(key)?.instructions).toContain(
          '- "Lease": https://example.com/lease',
        );
      expect(yield* SubscriptionRef.get(agents.sent)).toHaveLength(sent);
      const { chat: next } = yield* newChat(project.id, "Plan");
      expect(agents.made.get(next.key)?.instructions).toContain("Lease");
      yield* quark.call(projectsService.removeItem, {
        project: project.id,
        item: { kind: "link", url: "https://example.com/lease" },
      });
      expect(agents.made.get(main.key)?.instructions).not.toContain("example.com/lease");
      expect((yield* quark.read(projectsService.state)).projects[0]?.items).toEqual([]);
      const missing = join(quark.dataDir, "missing.pdf");
      expect(
        yield* Effect.flip(
          quark.call(projectsService.addItems, {
            project: project.id,
            items: [{ kind: "file", path: missing }],
          }),
        ),
      ).toMatchObject({
        _tag: "ITEM_FILE_MISSING",
        path: missing,
        message: "That file isn't there.",
      });
      // A file that is there is pointed to.
      const there = join(quark.dataDir, "projects.db");
      yield* asMain.call(projectTools.item, {
        project: project.id,
        item: { kind: "file", path: there },
      });
      expect((yield* asMain.call(projectTools.readProject, { project: project.id })).items).toEqual(
        [{ kind: "file", path: there }],
      );
      expect(agents.made.get(main.key)?.instructions).toContain(there);
    }),
);

it.effect("saves the person's list of a project's gluons whole, in their order", () =>
  Effect.gen(function* () {
    const { project, quark, store } = yield* setup();
    const gluons = Effect.map(store, ({ projects }) => projects[0]?.gluons);
    yield* quark.call(projectsService.setGluons, { project: project.id, gluons: [checkout] });
    yield* quark.call(projectsService.setGluons, {
      project: project.id,
      gluons: [release, checkout],
    });
    expect(yield* gluons).toEqual([release, checkout]);
    // More than a project holds is refused, and changes nothing.
    const many = Array.from({ length: GLUONS_PER_PROJECT + 1 }, (_, n) => ({
      ...checkout,
      id: `s${n}`,
    }));
    expect(
      yield* Effect.flip(
        quark.call(projectsService.setGluons, { project: project.id, gluons: many }),
      ),
    ).toMatchObject({ _tag: "GLUON_LIMIT" });
    expect(yield* gluons).toEqual([release, checkout]);
  }),
);

it.effect(
  "points every agent of the project to its gluons in Matter's lines, starting no turn",
  () =>
    Effect.gen(function* () {
      const { agents, asMain, chat: newChat, main, project, quark, seen, store } = yield* setup();
      const { chat: other } = yield* newChat(project.id, "Lease");
      const sent = (yield* SubscriptionRef.get(agents.sent)).length;
      const gluons = Effect.map(store, ({ projects }) => projects[0]?.gluons);
      yield* TestClock.adjust(1);
      yield* asMain.call(projectTools.gluon, { project: project.id, gluon: checkout });
      for (const key of [main.key, other.key])
        expect(agents.made.get(key)?.instructions).toContain(gluonLines([checkout]));
      expect(yield* SubscriptionRef.get(agents.sent)).toHaveLength(sent);
      expect(yield* gluons).toEqual([checkout]);
      // Held already, it stays as it was added.
      yield* asMain.call(projectTools.gluon, {
        project: project.id,
        gluon: { ...checkout, title: "Renamed" },
      });
      expect(yield* gluons).toEqual([checkout]);
      // A chat made since takes the list.
      yield* TestClock.adjust(1);
      const { chat } = yield* newChat(project.id);
      expect(agents.made.get(chat.key)?.instructions).toContain(gluonLines([checkout]));
      // The person's order is the project's.
      yield* TestClock.adjust(1);
      yield* quark.call(projectsService.setGluons, {
        project: project.id,
        gluons: [release, checkout],
      });
      expect(yield* gluons).toEqual([release, checkout]);
      expect(agents.made.get(chat.key)?.instructions).toContain(gluonLines([release, checkout]));
      yield* asMain.call(projectTools.gluon, {
        project: project.id,
        gluon: checkout,
        remove: true,
      });
      expect(agents.made.get(main.key)?.instructions).toContain(gluonLines([release]));
      expect(yield* SubscriptionRef.get(agents.sent)).toHaveLength(sent);
      expect(
        yield* Effect.flip(
          asMain.call(projectTools.gluon, { project: project.id, gluon: checkout, remove: true }),
        ),
      ).toMatchObject({ _tag: "GLUON_GONE", message: "The project doesn't hold that gluon." });
      // After a restart, each agent is told what it was, and nothing again.
      const before = new Map([...agents.made].map(([key, made]) => [key, made.instructions]));
      const opened = agents.opens.length;
      yield* quark.restart;
      // Shown, each opens again: what they're told is what they were told.
      yield* quark.call(projectsService.openConversation, { conversation: main.id });
      yield* quark.call(projectsService.openConversation, { conversation: chat.id });
      yield* seen(main.key, (agent) => agent?.status !== undefined);
      yield* seen(chat.key, (agent) => agent?.status !== undefined);
      const reopened = agents.opens.slice(opened);
      for (const key of [main.key, chat.key])
        expect(reopened.find((each) => each.key === key)?.descriptor.instructions).toBe(
          before.get(key),
        );
      expect(yield* gluons).toEqual([release]);
    }),
);

it.effect(
  "gives an edited project's open agents its names at once: their place, what they're told, the name Matter gives their messages, and their search authors",
  () =>
    Effect.gen(function* () {
      const { agents, asMain, chat: newChat, main, project, quark, seen, store } = yield* setup();
      const { chat } = yield* newChat(project.id, "Kitchen");
      const { chat: other } = yield* newChat(project.id, "Lease");
      const authors = Effect.map(
        quark.call(projectsService.search, { query: "deposit" }),
        ({ found }) => found.flatMap(({ lines }) => lines.map((line) => line.author)),
      );
      yield* agents.news(main.key, {
        state: idle,
        entries: turnEnd("u1", "completed", "Deposit is high."),
      });
      yield* seen(main.key, (agent) => agent?.answer?.text === "Deposit is high.");
      expect(yield* authors).toEqual(["Reader"]);

      yield* quark.call(projectsService.editProject, {
        project: project.id,
        name: "Flat",
        mainName: "Mira",
        section: null,
      });
      const now = yield* store;
      expect(now.projects[0]?.name).toBe("Flat");
      expect(now.conversations.find((each) => each.id === main.id)).toMatchObject({
        key: main.key,
        name: "Mira",
      });
      const place = {
        [main.key]: "Flat",
        [chat.key]: "Flat › Kitchen",
        [other.key]: "Flat › Lease",
      };
      for (const [key, where] of Object.entries(place)) {
        expect(agents.made.get(key)?.place).toBe(where);
        expect(agents.made.get(key)?.instructions).toContain('Project "Flat" (');
        expect(agents.made.get(key)?.instructions).toContain('You are "Mira",');
      }
      expect(agents.made.get(main.key)?.name).toBe("Mira");
      expect(agents.made.get(chat.key)?.name).toBe("Claude");
      expect(agents.made.get(other.key)?.name).toBe("Claude");
      // Read again as it was got again, what it said goes under its new name.
      yield* agents.news(main.key, { entries: turnEnd("u2", "completed", "Noted.", 20) });
      yield* seen(main.key, (agent) => agent?.answer?.text === "Noted.");
      expect(yield* authors).toEqual(["Mira"]);
      yield* asMain.call(projectTools.message, { to: { chat: other.id }, text: "Go on." });
      expect((yield* agents.toldAll(other.key, 1)).at(-1)).toBe(
        from({ project: project.id }, "Go on."),
      );
    }),
);

// Fails if a change replaces a list or its rows: Matter sends every window
// what isn't the value it was, all the chats of every project for one's name.
it.effect("changes only what changed of what the window draws, as one opened afresh reads it", () =>
  Effect.gen(function* () {
    const { chat: newChat, project, quark, store } = yield* setup();
    const garden = yield* quark.call(projectsService.createProject, {
      name: "Garden",
      folder: quark.dataDir,
      engine: "claude",
      instructions: "",
    });
    const { chat: lease } = yield* newChat(project.id, "Lease");
    yield* newChat(project.id, "Movers");
    const { chat: beds } = yield* newChat(garden.id, "Beds");
    /** The IDs of the rows that aren't the value they were, once `change` is made. */
    const changed = <E, R>(change: Effect.Effect<unknown, E, R>) =>
      Effect.gen(function* () {
        const rows = Effect.map(store, (of) => [...of.projects, ...of.conversations]);
        const was = new Set<unknown>(yield* rows);
        yield* change;
        return (yield* rows).filter((each) => !was.has(each)).map(({ id }) => id);
      });
    const keep = (as: "pinned" | null) =>
      quark.call(projectsService.keep, { item: { kind: "chat", id: lease.id }, as });
    expect(
      yield* changed(quark.call(projectsService.renameChat, { chat: lease.id, title: "Deposit" })),
    ).toEqual([lease.id]);
    expect(yield* changed(keep("pinned"))).toEqual([lease.id]);
    expect(yield* changed(keep(null))).toEqual([lease.id]);
    expect((yield* store).conversations.find(({ id }) => id === lease.id)).not.toHaveProperty(
      "kept",
    );
    const { projects } = yield* store;
    expect(
      yield* changed(
        quark.call(projectsService.moveProject, {
          project: garden.id,
          section: null,
          before: project.id,
        }),
      ),
    ).toEqual([project.id, garden.id]);
    // Moved, a project is its place alone: what it holds is the value it was.
    for (const [at, moved] of (yield* store).projects.entries())
      expect(moved.items).toBe(projects[at]?.items);
    expect(yield* changed(quark.call(projectsService.deleteChat, { chat: lease.id }))).toEqual([]);
    const kept = yield* store;
    yield* quark.restart;
    expect(yield* store).toEqual(kept);
    expect(
      yield* changed(quark.call(projectsService.deleteProject, { project: project.id })),
    ).toEqual([]);
    expect((yield* store).conversations.map(({ id }) => id)).toEqual([
      garden.conversation,
      beds.id,
    ]);
  }),
);

it.effect(
  "edits a project for an agent in one step: what it leaves out kept, a section by name, the instructions it replaced answered",
  () =>
    Effect.gen(function* () {
      const { asMain, project } = yield* setup();
      expect(yield* asMain.call(projectTools.readProject, { project: project.id })).toMatchObject({
        name: "Apartment",
        mainName: "Reader",
        section: null,
        instructions: "Keep costs under 2000.",
      });
      expect(
        yield* asMain.call(projectTools.editProject, {
          project: project.id,
          name: "Flat",
          section: "Work",
          instructions: "Metric units.",
        }),
      ).toEqual({
        name: "Flat",
        mainName: "Reader",
        section: "Work",
        replaced: "Keep costs under 2000.",
      });
      expect(
        yield* asMain.call(projectTools.editProject, { project: project.id, section: null }),
      ).toEqual({ name: "Flat", mainName: "Reader", section: null });
    }),
);

it.effect(
  "takes what an agent gives trimmed, as it reads it: names, instructions, a title and a query",
  () =>
    Effect.gen(function* () {
      const { asMain, project, store } = yield* setup();
      yield* asMain.call(projectTools.editProject, {
        project: project.id,
        name: " Flat ",
        mainName: "Mira\n",
        section: "  Work",
        instructions: "\nMetric units. ",
      });
      expect(yield* asMain.call(projectTools.readProject, { project: project.id })).toMatchObject({
        name: "Flat",
        mainName: "Mira",
        section: "Work",
        instructions: "Metric units.",
      });
      yield* asMain.call(projectTools.item, {
        project: project.id,
        item: { kind: "link", url: "https://example.com/lease", title: " Lease " },
      });
      expect((yield* store).projects[0]?.items).toEqual([
        { kind: "link", url: "https://example.com/lease", title: "Lease" },
      ]);
      expect(yield* asMain.call(projectTools.find, { query: "  flat " })).toMatchObject({
        found: [{ project: project.id }],
      });
    }),
);

it.effect(
  "holds fifty gluons for a project, refusing one more by its limit, changing nothing",
  () =>
    Effect.gen(function* () {
      const { agents, asMain, main, project, store } = yield* setup();
      const gluon = (n: number) => ({
        quark: { id: "code", installation: "i-code", title: "Code" },
        kind: "session",
        id: `s${n}`,
        title: `Session ${n}`,
      });
      for (let n = 0; n < 50; n++)
        yield* asMain.call(projectTools.gluon, { project: project.id, gluon: gluon(n) });
      const told = agents.made.get(main.key)?.instructions;
      expect(
        yield* Effect.flip(
          asMain.call(projectTools.gluon, { project: project.id, gluon: gluon(50) }),
        ),
      ).toMatchObject({
        _tag: "GLUON_LIMIT",
        message: "This project already holds 50 gluons.",
        guidance: "Remove one before adding another.",
      });
      expect((yield* store).projects[0]?.gluons).toHaveLength(50);
      expect(agents.made.get(main.key)?.instructions).toBe(told);
    }),
);

it.effect(
  "makes a project's main agent on the person's default when no engine is picked, named by it",
  () =>
    Effect.gen(function* () {
      const { quark, store } = yield* setup();
      const shed = yield* quark.call(projectsService.createProject, {
        name: "Shed",
        folder: quark.dataDir,
        instructions: "",
      });
      // Matter's double makes an agent asked for no engine on Claude, the person's default here.
      expect(
        (yield* store).conversations.find((each) => each.id === shed.conversation),
      ).toMatchObject({ kind: "main", engine: "claude", name: "Claude" });
    }),
);

it.effect(
  "reads a project with maximum text and references a page at a time, each within what Matter takes, nothing lost",
  () =>
    Effect.gen(function* () {
      const { asMain, quark } = yield* setup();
      // JSON's longest: a control character is six bytes, where one is allowed; else an emoji's four.
      const control = "\u0001";
      const wide = "😀";
      // A folder as long as a path may be on this system (macOS allows 1,024 bytes), each name as long as one may be.
      const names = process.platform === "darwin" ? 3 : 15;
      const folder = join(
        quark.dataDir,
        ...Array.from({ length: names }, () => control.repeat(255)),
      );
      mkdirSync(folder, { recursive: true });
      const made = yield* quark.call(projectsService.createProject, {
        name: wide.repeat(NAME_CHARS),
        mainName: wide.repeat(NAME_CHARS),
        folder,
        engine: "claude",
        instructions: control.repeat(INSTRUCTIONS_CHARS),
        section: wide.repeat(NAME_CHARS),
      });
      const project = made.id;
      const items = Array.from({ length: ITEMS_PER_PROJECT }, (_, n) => {
        const url = `https://example.com/${n}/`;
        return {
          kind: "link" as const,
          url: url + control.repeat(CONTEXT_LIMITS.urlChars - url.length),
          title: control.repeat(CONTEXT_LIMITS.titleChars),
        };
      });
      yield* quark.call(projectsService.addItems, { project, items });
      const gluons = Array.from({ length: GLUONS_PER_PROJECT }, (_, n) => ({
        quark: { id: "code", installation: "i".repeat(128), title: wide.repeat(256) },
        kind: `k${"k".repeat(63)}`,
        id: `${n}`.padEnd(512, control),
        title: wide.repeat(200),
      }));
      yield* quark.call(projectsService.setGluons, { project, gluons });
      // Read on as an agent does, by each answer's `next`, measuring the JSON it reads.
      type Page = {
        instructions: string;
        items: readonly unknown[];
        gluons: readonly unknown[];
        next?: number;
      };
      const pages: Page[] = [];
      for (let from: number | undefined = 0; from !== undefined; ) {
        const page: Page = yield* asMain.call(projectTools.readProject, { project, from });
        expect(new TextEncoder().encode(JSON.stringify(page)).length).toBeLessThanOrEqual(65_536);
        // The project's names and folder come once, first.
        if (pages.length === 0)
          expect(page).toMatchObject({ name: wide.repeat(NAME_CHARS), folder });
        else expect(page).not.toHaveProperty("folder");
        pages.push(page);
        from = page.next;
      }
      expect(pages.length).toBeGreaterThan(1);
      expect(pages.map((page) => page.instructions).join("")).toBe(
        control.repeat(INSTRUCTIONS_CHARS),
      );
      expect(pages.flatMap((page) => page.items)).toEqual(items);
      expect(pages.flatMap((page) => page.gluons)).toEqual(gluons);
    }),
);

it.effect("a missing home-relative folder names the expanded folder and creates no project", () =>
  Effect.gen(function* () {
    const { quark, store } = yield* run();
    const folder = join(quark.dataDir, "missing");
    const given = `~/${relative(homedir(), folder)}`;
    const failure = yield* Effect.flip(
      quark.agent.call(projectTools.createProject, {
        name: "Missing project",
        mainName: "Reader",
        folder: given,
      }),
    );
    expect(failure).toMatchObject({ code: "AGENT_FOLDER_MISSING", folder });
    expect((yield* store).projects).toEqual([]);
  }),
);
