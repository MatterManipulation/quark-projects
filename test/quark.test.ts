// What only Matter's real host shows of Projects: its tools as agents list
// them, calls through Matter's endpoint, a start that fails, its palette
// index, its gluons, another installation's agents, and its data across a
// restart. Each test runs it as Matter does, in processes of its own.
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "@effect/vitest";
import type { GluonState } from "@matter/sdk";
import { runQuark } from "@matter/testing";
import Database from "better-sqlite3";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { projectsService, projectTools } from "../src/service.js";
import { Foreign } from "./fixtures/foreign-agent/src/index.js";
import { from } from "./harness.js";
import { opened } from "./stores.js";

const folder = fileURLToPath(new URL("../", import.meta.url));
/** What an agent reads of a tool's answer: its JSON. */
const answerOf = (result: { content: readonly { type: string; text?: string }[] }) =>
  JSON.parse(result.content.find((part) => part.type === "text")?.text ?? "null");

/** Projects as Matter runs it, with Apartment made by an agent outside Matter. */
const hosted = Effect.gen(function* () {
  const quark = yield* runQuark({ folder });
  const made = yield* quark.agent.call(projectTools.createProject, {
    name: "Apartment",
    mainName: "Reader",
    folder: quark.dataDir,
    engine: "claude",
    instructions: "Keep costs under 2000.",
  });
  const store = yield* quark.read(projectsService.state);
  const main = store.conversations.find((each) => each.project === made.id);
  if (!main) throw new Error("No main conversation");
  return { quark, project: made.id, main };
});

it.effect("offers a new project the engines Matter offers, by their names, with their limits", () =>
  Effect.gen(function* () {
    const quark = yield* runQuark({ folder });
    const engines = yield* quark.call(projectsService.engines);
    expect(engines.map((each) => [each.id, each.name])).toEqual([
      ["claude", "Claude"],
      ["codex", "Codex"],
      ["opencode", "OpenCode"],
      ["pi", "Pi"],
      ["antigravity", "Antigravity"],
    ]);
    expect(engines[0]).toMatchObject({ fork: expect.any(String) });
    // Antigravity can't start a chat from an earlier point.
    expect(engines.find((each) => each.id === "antigravity")).toMatchObject({ fork: "none" });
  }),
);

it.effect("lists its eleven tools to agents under their names, titles and hints", () =>
  Effect.gen(function* () {
    const quark = yield* runQuark({ folder });
    const tools = (yield* quark.tools).filter((tool) => tool.name.startsWith("matter_projects_"));
    expect(
      tools
        .map((tool) => ({
          name: tool.name,
          title: tool.annotations?.title ?? tool.title,
          read: tool.annotations?.readOnlyHint ?? false,
          destructive: tool.annotations?.destructiveHint ?? false,
          open: tool.annotations?.openWorldHint ?? false,
          asks: tool._meta?.["matter/asksThePerson"] ?? false,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    ).toEqual(
      [
        ["create_project", "Create a project"],
        ["find", "Find projects and conversations", { read: true }],
        ["read", "Read a conversation", { read: true }],
        ["read_project", "Read a project", { read: true }],
        ["item", "Add or remove a file or link"],
        ["gluon", "Add or remove a gluon"],
        ["edit_project", "Edit a project"],
        ["start_chat", "Start a chat"],
        ["rename_chat", "Rename a chat"],
        ["delete", "Delete a project or chat", { destructive: true, asks: true }],
        ["message", "Message a project's agent"],
      ]
        .map(([name, title, hints]) => ({
          name: `matter_projects_${name}`,
          title,
          read: false,
          destructive: false,
          open: false,
          asks: false,
          ...(hints as object | undefined),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    );
    // Each says how long what it takes may be, where an agent reads it before it calls.
    const fields = (name: string) =>
      tools.find((tool) => tool.name === `matter_projects_${name}`)?.inputSchema.properties;
    expect(fields("create_project")).toMatchObject({
      name: { minLength: 1, maxLength: 64 },
      mainName: { minLength: 1, maxLength: 64 },
      instructions: { maxLength: 8_000 },
    });
    expect(fields("message")).toMatchObject({ text: { minLength: 1, maxLength: 200_000 } });
    expect(fields("find")).toMatchObject({ query: { minLength: 1, maxLength: 200 } });
    expect(fields("start_chat")).toMatchObject({ title: { minLength: 1, maxLength: 64 } });
    // Each says what it is for and when to use it, in at most two sentences and
    // 240 bytes; what a field means is that field's own description.
    for (const tool of tools) {
      const said = tool.description ?? "";
      expect(new TextEncoder().encode(said).length, tool.name).toBeLessThanOrEqual(240);
      expect(said.split(/(?<=[.!?])\s+(?=[A-Z`])/).length, tool.name).toBeLessThanOrEqual(2);
    }
    const described = { description: expect.any(String) };
    expect(fields("create_project")).toMatchObject({
      mainName: described,
      instructions: described,
    });
    expect(fields("edit_project")).toMatchObject({ mainName: described, instructions: described });
    expect(fields("find")).toMatchObject({ query: described });
    expect(fields("start_chat")).toMatchObject({ title: described });
    expect(fields("delete")).toMatchObject({ target: described });
    expect(fields("message")).toMatchObject({ to: described });
  }),
);

it.effect("an agent makes a project on the person's default agent when it names none", () =>
  Effect.gen(function* () {
    const quark = yield* runQuark({ folder });
    const { id } = yield* quark.agent.call(projectTools.createProject, {
      name: "Shed",
      mainName: "Keeper",
      folder: quark.dataDir,
    });
    const store = yield* quark.read(projectsService.state);
    const shed = store.projects.find((each) => each.id === id);
    // Matter's double makes an agent asked for no engine on Claude, the person's default here.
    expect(store.conversations.find((each) => each.id === shed?.conversation)).toMatchObject({
      kind: "main",
      name: "Keeper",
      engine: "claude",
    });
  }),
);

it.effect("refuses to start on data it can't read, and Matter says why in Projects' words", () =>
  Effect.gen(function* () {
    const scratch = mkdtempSync(join(tmpdir(), "projects-unsupported-"));
    const bytes = yield* Effect.sync(() => {
      const db = new Database(join(scratch, "projects.db"));
      db.exec("CREATE TABLE projects(id TEXT)");
      db.pragma("user_version = 1");
      db.close();
      const read = readFileSync(join(scratch, "projects.db"));
      rmSync(scratch, { recursive: true, force: true });
      return read;
    });
    const quark = yield* runQuark({ folder, data: { "projects.db": bytes } });
    const refused = yield* Effect.flip(quark.agent.call(projectTools.find, {}));
    // Matter says Projects isn't running, in Projects' words, with what an agent should do.
    expect(refused._tag).toBe("QUARK_NOT_RUNNING");
    expect(refused.message).toContain(
      "Projects' saved data doesn't match this version and isn't converted.",
    );
    expect(refused.guidance).toContain("Also delete its data");
    // Its data is left as it was.
    expect(readFileSync(join(quark.dataDir, "projects.db"))).toEqual(bytes);
  }),
);

const privateGluon = {
  quark: { id: "code", installation: "i-code", title: "Code" },
  kind: "session",
  id: "s1",
  title: "Checkout",
};

/** The gluons Matter shows under a tool's answer, apart from the answer itself. */
const gluonsOf = (result: { _meta?: Record<string, unknown> }) => result._meta?.["matter/gluons"];

it.effect("shows the project an agent creates under its call, beside its answer", () =>
  Effect.gen(function* () {
    const quark = yield* runQuark({ folder });
    const raw = yield* quark.agent.mcp("matter_projects_create_project", {
      name: "Apartment",
      mainName: "Reader",
      folder: quark.dataDir,
      engine: "claude",
    });
    const { id } = answerOf(raw);
    expect(answerOf(raw)).toEqual({ id: expect.stringMatching(/^[a-z0-9]{1,24}$/) });
    expect(gluonsOf(raw)).toEqual([{ kind: "project", id, title: "Apartment" }]);
    expect((yield* quark.read(projectsService.state)).projects.map((each) => each.id)).toEqual([
      id,
    ]);
  }),
);

it.effect(
  "lets any agent write to any conversation, shows the project under its call, and tells one of Projects' agents' readers where to answer",
  () =>
    Effect.gen(function* () {
      const { quark, project, main } = yield* hosted;
      const chat = yield* quark.call(projectsService.startChat, { project });
      const before = quark.agents.messages.length;
      const raw = yield* quark.agent.mcp("matter_projects_message", {
        to: { project },
        text: "Status?",
      });
      expect(answerOf(raw)).toEqual({ message: expect.any(String), held: false });
      expect(gluonsOf(raw)).toEqual([{ kind: "project", id: project, title: "Apartment" }]);
      /** What reached agents, once there are `count`: each goes after its call answers. */
      const reached = (count: number) =>
        Effect.map(
          quark.agents.until(({ messages }) => messages.length >= count),
          () => quark.agents.messages,
        );
      expect((yield* reached(before + 1)).at(-1)).toEqual({
        kind: "quark",
        key: main.key,
        text: "Status?",
      });
      // Another project's main agent writes as itself, saying where to answer it.
      const garden = yield* quark.agent.call(projectTools.createProject, {
        name: "Garden",
        mainName: "Gardener",
        folder: quark.dataDir,
        engine: "codex",
      });
      const gardener = (yield* quark.read(projectsService.state)).conversations.find(
        (each) => each.project === garden.id,
      );
      if (!gardener) throw new Error("No Gardener");
      const across = yield* quark
        .ownAgent(gardener.key)
        .mcp("matter_projects_message", { to: { project }, text: "Need the plan." });
      expect(gluonsOf(across)).toEqual([{ kind: "project", id: project, title: "Apartment" }]);
      expect((yield* reached(before + 2)).at(-1)).toEqual({
        kind: "quark",
        key: main.key,
        text: from({ project: garden.id }, "Need the plan."),
      });
      // A chat's agent too, from another project or from outside Matter.
      yield* quark.ownAgent(gardener.key).mcp("matter_projects_message", {
        to: { chat: chat.id },
        text: "And the lease?",
      });
      yield* quark.agent.mcp("matter_projects_message", { to: { chat: chat.id }, text: "Ok?" });
      expect((yield* reached(before + 4)).slice(-2)).toEqual([
        {
          kind: "quark",
          key: chat.key,
          text: from({ project: garden.id }, "And the lease?"),
        },
        {
          kind: "quark",
          key: chat.key,
          text: "Ok?",
        },
      ]);
    }),
);

it.effect("takes a main agent call through typed and MCP entries", () =>
  Effect.gen(function* () {
    const { quark, main, project } = yield* hosted;
    const chat = yield* quark.call(projectsService.startChat, { project });
    const own = quark.ownAgent(main.key);
    expect(yield* own.call(projectTools.find, { project })).toMatchObject({
      conversations: [{ project }, { chat: chat.id }],
    });
    expect(
      answerOf(
        yield* own.mcp("matter_projects_message", {
          to: { chat: chat.id },
          text: "Check the lease.",
        }),
      ),
    ).toMatchObject({ held: false });
    yield* quark.agents.until(({ messages }) =>
      messages.some((each) => "key" in each && each.key === chat.key),
    );
    expect(answerOf(yield* own.mcp("matter_projects_find", { project }))).toMatchObject({
      conversations: [{ project }, { chat: chat.id }],
    });
  }),
);

it.effect("refuses at Matter's endpoint what doesn't fit a tool, making nothing", () =>
  Effect.gen(function* () {
    const { quark, project } = yield* hosted;
    const before = yield* quark.read(projectsService.state);
    const refused = [
      yield* quark.agent.mcp("matter_projects_read", { conversation: { project, chat: project } }),
      yield* quark.agent.mcp("matter_projects_create_project", {
        name: "Tab\there",
        mainName: "Reader",
        folder: quark.dataDir,
        engine: "claude",
      }),
      yield* quark.agent.mcp("matter_projects_edit_project", { project, mainName: "Two\nlines" }),
    ];
    for (const answer of refused) {
      expect(answerOf(answer)).toMatchObject({ ok: false, code: "INVALID_INPUT" });
      expect(gluonsOf(answer)).toBeUndefined();
    }
    expect(yield* quark.read(projectsService.state)).toEqual(before);
    // A record that isn't there is the window's coded refusal, as Matter carries it.
    expect(
      yield* Effect.flip(quark.call(projectsService.openConversation, { conversation: "missing" })),
    ).toMatchObject({ _tag: "CONVERSATION_NOT_FOUND", id: "missing" });
  }),
);

it.effect("keeps its projects and conversations across a restart, a main agent on Pi's too", () =>
  Effect.gen(function* () {
    const quark = yield* runQuark({ folder });
    const made = yield* quark.agent.call(projectTools.createProject, {
      name: "Lease",
      mainName: "Reader",
      folder: quark.dataDir,
      engine: "pi",
      instructions: "Keep the lease.",
    });
    const main = (yield* quark.read(projectsService.state)).conversations.find(
      (each) => each.project === made.id,
    );
    if (!main) throw new Error("No main conversation");
    yield* quark.call(projectsService.startChat, { project: made.id });
    const before = yield* quark.read(projectsService.state);
    yield* quark.restart;
    expect(yield* quark.read(projectsService.state)).toEqual(before);
    expect(before.conversations.find((each) => each.id === main.id)?.engine).toBe("pi");
    expect((yield* quark.read(projectsService.live)).ready).toBe(true);
  }),
);

it.effect("gives Matter's palette its projects and chats as Matter took them", () =>
  Effect.gen(function* () {
    const { quark, project } = yield* hosted;
    const chat = yield* quark.call(projectsService.startChat, { project });
    yield* quark.call(projectsService.renameChat, { chat: chat.id, title: "Read" });
    yield* quark.agent.call(projectTools.find, {});
    expect(quark.palette.entries).toMatchObject([
      {
        id: `project:${project}`,
        title: "Apartment",
        kind: "Project",
        target: { kind: "place", view: "projects", params: { project } },
      },
      {
        id: `chat:${chat.id}`,
        title: "Read",
        kind: "Chat",
        target: { kind: "place", view: "projects", params: { chat: chat.id } },
      },
    ]);
    yield* quark.restart;
    yield* quark.agent.call(projectTools.find, {});
    expect(quark.palette.entries.map((each) => each.id)).toEqual([
      `project:${project}`,
      `chat:${chat.id}`,
    ]);
  }),
);

it.effect("offers projects as gluons, newest first, a page at a time, by the start of a word", () =>
  Effect.gen(function* () {
    const { quark, project } = yield* hosted;
    const garden = yield* quark.agent.call(projectTools.createProject, {
      name: "Garden",
      mainName: "Gardener",
      folder: quark.dataDir,
      engine: "claude",
    });
    const page = yield* quark.searchGluons("projects", { limit: 1 });
    expect(page.items).toMatchObject([{ id: garden.id, title: "Garden", kind: "project" }]);
    expect(page.more).toBe(true);
    const all = yield* quark.searchGluons("projects", { limit: 10 });
    expect(all.items.map((item) => item.id)).toEqual([garden.id, project]);
    expect((yield* quark.searchGluons("projects", { query: "art", limit: 10 })).items).toEqual([]);
  }),
);

it.effect("describes a project as a gluon again only as it changes, no other", () =>
  Effect.gen(function* () {
    const { quark, project } = yield* hosted;
    const garden = yield* quark.agent.call(projectTools.createProject, {
      name: "Garden",
      mainName: "Gardener",
      folder: quark.dataDir,
      engine: "claude",
    });
    const watch = (query: string, title: string) =>
      Effect.gen(function* () {
        const [gluon] = (yield* quark.searchGluons("projects", { query, limit: 10 })).items;
        if (!gluon) throw new Error(`No gluon for ${query}`);
        // Matter's hub calls `hear` as it hears: what it heard, and once it hears `title`.
        const heard: (GluonState | null)[] = [];
        const titled = yield* Deferred.make<void>();
        const first = yield* Deferred.make<void>();
        yield* quark.watchGluon(gluon, (state) => {
          heard.push(state);
          Deferred.doneUnsafe(first, Effect.void);
          if (state?.type === "described" && state.description.title === title)
            Deferred.doneUnsafe(titled, Effect.void);
        });
        yield* Deferred.await(first);
        return { heard, titled };
      });
    const home = yield* watch("apartment", "Flat");
    const plot = yield* watch("garden", "Plot");
    const homeHeard = home.heard.length;
    yield* quark.agent.call(projectTools.editProject, { project: garden.id, name: "Plot" });
    yield* Deferred.await(plot.titled);
    // Apartment heard nothing of Garden's change; its own reaches it once.
    yield* quark.agent.call(projectTools.editProject, { project, name: "Flat" });
    yield* Deferred.await(home.titled);
    expect(home.heard.length).toBe(homeHeard + 1);
  }),
);

it.effect(
  "takes another installation's agent under the same key for another quark's, which does what the person can, signed as itself",
  () =>
    Effect.gen(function* () {
      const quark = yield* runQuark({
        answer: () => "cancelled",
        folder: fileURLToPath(new URL("./fixtures/foreign-agent/", import.meta.url)),
        providers: [folder],
      });
      // Projects' own agent "reader", in its data beside the fixture's.
      const key = "reader";
      const made = { id: "p1" };
      yield* Effect.scoped(
        Effect.flatMap(opened(join(quark.dataDir, "..", "projects")), (store) =>
          Effect.andThen(
            store.createProject(
              { id: made.id, name: "Apartment", folder: quark.dataDir, instructions: "" },
              { id: "c1", key, name: "Reader", engine: "claude" },
              1,
            ),
            Effect.all([
              store.createChat({ id: "h1", project: made.id, key: "chath1", engine: "claude" }, 2),
              store.addItems(made.id, [{ kind: "link", url: "https://example.com/private" }]),
              store.changeGluons(made.id, () => Result.succeed([privateGluon])),
              store.index(made.id, "chath1", [
                {
                  entry: "e1",
                  kind: "reply",
                  turn: "u1",
                  at: 5,
                  author: "Claude",
                  text: "The secret clause.",
                },
              ]),
            ]),
          ),
        ),
      );
      yield* quark.agent.call(Foreign.open, { key, folder: quark.dataDir });
      const foreign = quark.ownAgent(key);
      const project = made.id;
      // It reads what the person can: every conversation, the project, and search.
      expect(yield* foreign.call(projectTools.find, { project })).toEqual({
        conversations: [
          { project, title: "Reader" },
          { chat: "h1", title: "New chat" },
        ],
      });
      expect(yield* foreign.call(projectTools.find, { query: "secret" })).toMatchObject({
        found: [{ project, chat: "h1" }],
      });
      // It changes what the person can, its mode its only ask.
      expect(
        yield* foreign.call(projectTools.editProject, {
          project,
          name: "Flat",
          section: "Homes",
          instructions: "Metric units.",
        }),
      ).toEqual({ name: "Flat", mainName: "Reader", section: "Homes" });
      const plan = { kind: "link" as const, url: "https://example.com/plan" };
      yield* foreign.call(projectTools.item, { project, item: plan });
      yield* foreign.call(projectTools.gluon, { project, gluon: privateGluon, remove: true });
      expect(yield* foreign.call(projectTools.readProject, { project })).toMatchObject({
        name: "Flat",
        section: "Homes",
        instructions: "Metric units.",
        items: [{ kind: "link", url: "https://example.com/private" }, plan],
        gluons: [],
      });
      expect(quark.asked).toEqual([]);
      // Its message is its own, though its key is the main agent's: not refused
      // as the main agent writing to itself. (The runner opens no agent of
      // Projects' for another quark's call, so what the main agent hears is
      // left to the stamped test in access.test.ts.)
      expect(
        yield* foreign.call(projectTools.message, { to: { project }, text: "Hello." }),
      ).toEqual({ message: expect.any(String), held: false });
      // It asks to delete the project on the person's card, not refused as
      // the main agent deleting where it runs; declined, nothing goes. (The
      // runner deletes no agent of Projects' for another quark's call: the yes
      // is access.test.ts's.)
      expect(
        yield* Effect.flip(foreign.call(projectTools.delete, { target: { project } })),
      ).toMatchObject({ _tag: "DECLINED" });
      expect(quark.asked.map((each) => each.input.title)).toEqual(["Delete project “Flat”?"]);
      expect((yield* quark.read(projectsService.state)).projects).toHaveLength(1);
    }),
);

it.effect(
  "an agent creates a project in its home shorthand, kept as the folder its agents use",
  () =>
    Effect.gen(function* () {
      const quark = yield* runQuark({ folder });
      const { id } = yield* quark.agent.call(projectTools.createProject, {
        name: "Home project",
        mainName: "Reader",
        folder: "~/.",
      });
      const project = (yield* quark.read(projectsService.state)).projects.find(
        (each) => each.id === id,
      );
      expect(project?.folder).toBe(homedir());
      expect(quark.agents.opened.map((made) => made.folder)).toEqual([homedir()]);
    }),
);
