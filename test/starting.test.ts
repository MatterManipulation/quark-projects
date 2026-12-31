// What Projects picks up as it starts again: what agents' journals say
// happened while it was down, what never went, and what each agent is told.
import { expect, it } from "@effect/vitest";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import { projectsService, projectTools } from "../src/service.js";
import { setup } from "./harness.js";
import { failure, idle, turnEnd, working } from "./scripted-agents.js";
import { raw } from "./stores.js";

it.effect(
  "indexes an agent's replies under its signature as it opens, what its journal gained while Projects was down too",
  () =>
    Effect.gen(function* () {
      const { agents, main, quark, seen } = yield* setup();
      yield* quark.stop;
      yield* agents.news(main.key, {
        state: idle,
        entries: turnEnd("u1", "completed", "Deposit is high."),
      });
      yield* quark.restart;
      // Shown, it opens, and what its journal gained is kept.
      yield* quark.call(projectsService.openConversation, { conversation: main.id });
      yield* seen(main.key, (agent) => agent?.answer?.text === "Deposit is high.");
      const { found } = yield* quark.call(projectsService.search, { query: "deposit" });
      expect(found.flatMap(({ lines }) => lines.map((line) => line.author))).toEqual(["Reader"]);
    }),
);

it.effect("names a chat switched while closed by its engine once it opens", () =>
  Effect.gen(function* () {
    const { agents, project, quark, chat: newChat } = yield* setup();
    const { chat } = yield* newChat(project.id, "Oak");
    yield* agents.personWrites(chat.key, "Price oak.");
    yield* agents.finish(chat.key, "completed", "40 a metre.");
    yield* agents.news(chat.key, { state: { ...idle, engine: "codex" } });
    yield* agents.madeAs(chat.key, (made) => made?.name === "Codex");
    yield* quark.restart;
    const { lines } = yield* quark.agent.call(projectTools.read, {
      conversation: { chat: chat.id },
    });
    expect(lines.at(-1)).toEqual({ from: "Codex", text: "40 a metre." });
    yield* agents.madeAs(chat.key, (made) => made?.name === "Codex");
  }),
);

// Fails if a closed agent keeps its old names in Matter until it opens: a
// card or a stamp of its would name the project and the agent as they were.
it.effect("gives a closed agent the edited names without opening it", () =>
  Effect.gen(function* () {
    const { agents, main, project, quark, chat: newChat } = yield* setup();
    const { chat } = yield* newChat(project.id, "Lease");
    // Started again a day later, Projects follows neither.
    yield* TestClock.adjust("25 hours");
    yield* quark.restart;
    yield* agents.handles(main.key, (count) => count === 0);
    yield* quark.call(projectsService.editProject, {
      project: project.id,
      name: "Flat",
      mainName: "Mira",
      section: null,
    });
    yield* agents.madeAs(main.key, (made) => made?.name === "Mira" && made.place === "Flat");
    const told = yield* agents.madeAs(chat.key, (made) => made?.place === "Flat › Lease");
    expect(told?.instructions).toContain('You are "Mira",');
    yield* quark.call(projectsService.renameChat, { chat: chat.id, title: "Deposit" });
    yield* agents.madeAs(chat.key, (made) => made?.place === "Flat › Deposit");
    // Told, not opened: Projects holds no handle of either.
    yield* agents.handles(main.key, (count) => count === 0);
    yield* agents.handles(chat.key, (count) => count === 0);
  }),
);

// Fails if an edit of what no agent is told tells them all again: Matter reads
// each closed chat's journal to do it, and says each one to every window.
it.effect("an edit that changes nothing its agents are told leaves them be", () =>
  Effect.gen(function* () {
    const { agents, main, project, quark, chat: newChat, store } = yield* setup();
    const { chat } = yield* newChat(project.id, "Lease");
    yield* TestClock.adjust("25 hours");
    yield* quark.restart;
    // Its main conversation shown, its chat closed.
    yield* quark.call(projectsService.openConversation, { conversation: main.id });
    const before = agents.opens.length;
    const edit = (name: string, section: string | null) =>
      quark.call(projectsService.editProject, {
        project: project.id,
        name,
        mainName: "Reader",
        section,
      });
    // As the Edit form sends it, names and all.
    yield* edit("Apartment", "Home");
    yield* edit("Apartment", "Home");
    yield* quark.call(projectsService.setInstructions, {
      project: project.id,
      instructions: project.instructions,
    });
    expect((yield* store).projects[0]?.section).not.toBeNull();
    // A new name reaches both, once: nothing told them before it.
    yield* edit("Flat", "Home");
    yield* agents.madeAs(main.key, (made) => made?.place === "Flat");
    yield* agents.madeAs(chat.key, (made) => made?.place === "Flat › Lease");
    expect(agents.opens.slice(before).map(({ key }) => key)).toEqual([main.key, chat.key]);
  }),
);

// Fails if a closed agent is told from the conversation as it was when the
// edit began: a chat renamed while the edit waited on an open agent would
// take its old name back.
it.effect("a closed chat renamed while an edit waits keeps its new name in Matter", () =>
  Effect.gen(function* () {
    const { agents, main, project, quark, chat: newChat } = yield* setup();
    const { chat } = yield* newChat(project.id, "Lease");
    yield* TestClock.adjust("25 hours");
    yield* quark.restart;
    // Its main conversation shown, its chat closed.
    yield* quark.call(projectsService.openConversation, { conversation: main.id });
    const held = yield* agents.holdOpen(main.key);
    const editing = yield* Effect.forkChild(
      quark.call(projectsService.editProject, {
        project: project.id,
        name: "Flat",
        mainName: "Reader",
        section: null,
      }),
    );
    yield* Deferred.await(held.reached);
    yield* quark.call(projectsService.renameChat, { chat: chat.id, title: "Deposit" });
    yield* agents.madeAs(chat.key, (made) => made?.place === "Flat › Deposit");
    // What the edit tells its closed chat, once its main agent is got again.
    const told = yield* agents.holdOpen(chat.key);
    yield* Deferred.succeed(held.release, undefined);
    expect((yield* Deferred.await(told.reached)).place).toBe("Flat › Deposit");
    yield* Deferred.succeed(told.release, undefined);
    yield* Fiber.join(editing);
  }),
);

// Fails if Matter's refusal to take a closed agent's new names vanishes: the
// edit succeeds, and nothing would say its agent still bears the old ones.
it.effect("a closed agent Matter won't tell the new names shows why", () =>
  Effect.gen(function* () {
    const { agents, main, project, quark, seen } = yield* setup();
    yield* TestClock.adjust("25 hours");
    yield* quark.restart;
    agents.refuseOpen.set(main.key, failure("AGENT_REOPEN_FAILED", "Its session is gone."));
    yield* quark.call(projectsService.editProject, {
      project: project.id,
      name: "Apartment",
      mainName: "Mira",
      section: null,
    });
    yield* seen(main.key, (agent) => agent?.problem?.code === "AGENT_REOPEN_FAILED");
    expect(agents.made.get(main.key)?.name).toBe("Reader");
    // Told the next time, it reads no journal: a problem stays until an open succeeds.
    yield* quark.call(projectsService.editProject, {
      project: project.id,
      name: "Apartment",
      mainName: "Mira Two",
      section: null,
    });
    yield* agents.madeAs(main.key, (made) => made?.name === "Mira Two");
    // The next one waits under the same permit, so this one has ended whole.
    const next = yield* agents.holdOpen(main.key);
    yield* quark.call(projectsService.editProject, {
      project: project.id,
      name: "Apartment",
      mainName: "Mira Three",
      section: null,
    });
    yield* Deferred.await(next.reached);
    expect((yield* quark.read(projectsService.live)).agents[main.key]?.problem?.code).toBe(
      "AGENT_REOPEN_FAILED",
    );
    yield* Deferred.succeed(next.release, undefined);
  }),
);

it.effect(
  "refuses to open an agent whose journal ends before it says anything, until Try again",
  () =>
    Effect.gen(function* () {
      const { agents, live, main, quark, seen } = yield* setup();
      agents.journalEnds.add(main.key);
      yield* quark.restart;
      expect(
        yield* Effect.flip(quark.call(projectsService.openConversation, { conversation: main.id })),
      ).toMatchObject({ _tag: "AGENT_NOT_FOUND" });
      yield* seen(main.key, (agent) => agent?.problem?.code === "AGENT_NOT_FOUND");
      expect(
        yield* Effect.flip(quark.call(projectsService.retry, { conversation: main.id })),
      ).toMatchObject({ _tag: "AGENT_NOT_FOUND" });
      agents.journalEnds.delete(main.key);
      yield* quark.call(projectsService.retry, { conversation: main.id });
      expect((yield* live).agents[main.key]?.problem).toBeUndefined();
      expect((yield* live).agents[main.key]?.status?.settled).toBe(true);
    }),
);

it.effect(
  "stopping while Matter opens an agent settles whoever waits on it, and lets go of what the open took",
  () =>
    Effect.gen(function* () {
      const { agents, main, project, quark } = yield* setup();
      yield* agents.handles(main.key, (count) => count === 1);
      // Getting the main agent again for new rules, Matter is slow to answer.
      const held = yield* agents.holdOpen(main.key);
      const waiting = yield* Effect.forkChild(
        quark.call(projectsService.setInstructions, {
          project: project.id,
          instructions: "Ask before signing.",
        }),
      );
      yield* Deferred.await(held.reached);
      yield* quark.stop;
      // The call ends, one way or the other, rather than waiting for ever.
      yield* Fiber.await(waiting);
      expect(yield* agents.handles(main.key, () => true)).toBe(0);
    }),
);

it.effect(
  "stopping while an agent's journal says nothing yet settles whoever waits on it, and lets go of it",
  () =>
    Effect.gen(function* () {
      const { agents, main, quark } = yield* setup();
      agents.journalSilent.add(main.key);
      yield* quark.stop;
      yield* quark.restart;
      // Shown, it opens, and waits on the journal's first word.
      const shown = yield* Effect.forkChild(
        quark.call(projectsService.openConversation, { conversation: main.id }),
      );
      yield* agents.handles(main.key, (count) => count === 1);
      const waiting = yield* Effect.forkChild(
        quark.call(projectsService.retry, { conversation: main.id }),
      );
      yield* quark.stop;
      yield* Fiber.await(shown);
      yield* Fiber.await(waiting);
      expect(yield* agents.handles(main.key, () => true)).toBe(0);
    }),
);

it.effect("lets go of what an open took when Matter refuses it, keeping the agent it had", () =>
  Effect.gen(function* () {
    const { agents, main, project, quark } = yield* setup();
    yield* agents.handles(main.key, (count) => count === 1);
    agents.refuseOpen.set(main.key, failure("AGENT_REOPEN_FAILED", "Its session is gone."));
    // Got again for new rules, Matter refuses: the attempt's handle goes, the open one stays.
    yield* quark.call(projectsService.setInstructions, {
      project: project.id,
      instructions: "Ask before signing.",
    });
    expect(agents.refuseOpen.has(main.key)).toBe(false);
    expect(yield* agents.handles(main.key, () => true)).toBe(1);
  }),
);

it.effect("shows Matter's own failure on an agent whose journal Matter can't read", () =>
  Effect.gen(function* () {
    const { agents, live, main, project, quark } = yield* setup();
    agents.refuseJournal.set(
      main.key,
      failure("AGENT_JOURNAL_UNREADABLE", "Its journal can't be read."),
    );
    // Got again for new rules, its journal is read anew, and Matter can't.
    yield* quark.call(projectsService.setInstructions, {
      project: project.id,
      instructions: "Ask before signing.",
    });
    expect((yield* live).agents[main.key]?.problem).toMatchObject({
      code: "AGENT_JOURNAL_UNREADABLE",
      message: "Its journal can't be read.",
    });
  }),
);

it.effect("keeps a chat's reopen failure through later news until Try again", () =>
  Effect.gen(function* () {
    const { agents, project, quark, seen, chat: newChat } = yield* setup();
    const { chat } = yield* newChat(project.id);
    const failure = { code: "AGENT_REOPEN_FAILED", message: "Its session is gone." };
    yield* agents.reopened(chat.key, { problem: failure });
    yield* seen(chat.key, (agent) => agent?.status?.failure !== undefined);
    yield* agents.news(chat.key, {
      state: { ...working, running: false, connection: "connecting" },
    });
    const after = yield* seen(chat.key, (agent) => agent?.status?.standing === "connecting");
    expect(after?.status?.failure).toMatchObject(failure);
    yield* quark.call(projectsService.retry, { conversation: chat.id });
    expect(
      (yield* quark.read(projectsService.live)).agents[chat.key]?.status?.failure,
    ).toBeUndefined();
  }),
);

it.effect(
  "keeps on a renamed main agent that Projects couldn't keep what it said, until Try again",
  () =>
    Effect.gen(function* () {
      const { agents, live, main, project, quark, seen } = yield* setup();
      yield* agents.personWrites(main.key, "How much is the deposit?");
      yield* agents.finish(main.key, "completed", "Deposit is high.");
      yield* seen(main.key, (agent) => agent?.answer?.text === "Deposit is high.");
      // Renamed, its replies are signed anew in the index, which refuses them.
      const db = yield* raw(quark.dataDir);
      db.exec(
        "CREATE TRIGGER refuse BEFORE INSERT ON lines BEGIN SELECT RAISE(ABORT, 'disk full'); END",
      );
      yield* quark.call(projectsService.editProject, {
        project: project.id,
        name: "Apartment",
        mainName: "Mira",
        section: null,
      });
      const shown = (yield* live).agents[main.key];
      expect(shown?.problem).toMatchObject({ code: "PROJECTS_WRITE_FAILED" });
      expect(shown?.status).toBeUndefined();
      // Try again reads its journal whole, signed as Mira.
      db.exec("DROP TRIGGER refuse");
      yield* quark.call(projectsService.retry, { conversation: main.id });
      expect((yield* live).agents[main.key]?.problem).toBeUndefined();
      expect((yield* live).agents[main.key]?.status?.settled).toBe(true);
      const { found } = yield* quark.call(projectsService.search, { query: "deposit" });
      expect(found.flatMap(({ lines }) => lines.map((line) => line.author))).toContain("Mira");
    }),
);

it.effect("leaves conversations untouched for a day closed until the person opens one", () =>
  Effect.gen(function* () {
    const { agents, main, project, quark, chat: newChat } = yield* setup();
    const { chat } = yield* newChat(project.id, "Lease");
    yield* TestClock.adjust("25 hours");
    yield* quark.stop;
    const before = agents.opens.length;
    yield* quark.restart;
    expect(agents.opens.slice(before)).toEqual([]);
    yield* quark.call(projectsService.openConversation, { conversation: main.id });
    expect(agents.opens.slice(before).map((each) => each.key)).toEqual([main.key]);
    expect(agents.opens.slice(before).map((each) => each.key)).not.toContain(chat.key);
  }),
);

it.effect(
  "opens and follows at start the conversations written to in the last day and not archived, so a turn a quit cut off carries on and each says how it stands",
  () =>
    Effect.gen(function* () {
      const { agents, chat: newChat, kept, main, project, quark, seen, store } = yield* setup();
      const chatted = Effect.fn(function* () {
        const { chat } = yield* newChat(project.id);
        yield* agents.personWrites(chat.key, `About ${chat.id}.`);
        yield* agents.finish(chat.key, "completed", "Done.");
        yield* kept(({ conversations }) =>
          conversations.some((each) => each.id === chat.id && each.kind === "chat" && each.titled),
        );
        return chat;
      });
      const old = yield* chatted();
      yield* TestClock.adjust("25 hours");
      // Chats made since: as new.
      const recent = yield* chatted();
      const archived = yield* chatted();
      yield* quark.call(projectsService.keep, {
        item: { kind: "chat", id: archived.id },
        as: "archived",
      });
      // A project made since: its main conversation is as new.
      const garden = yield* quark.call(projectsService.createProject, {
        name: "Garden",
        mainName: "Gardener",
        folder: quark.dataDir,
        engine: "claude",
        instructions: "",
      });
      const gardener = (yield* store).conversations.find((each) => each.id === garden.conversation);
      if (!gardener) throw new Error("Garden has no main conversation");
      yield* quark.stop;
      const before = agents.opens.length;
      yield* quark.restart;
      const opened = () => agents.opens.slice(before).map((each) => each.key);
      yield* agents.madeAs(recent.key, () =>
        [gardener.key, recent.key].every((key) => opened().includes(key)),
      );
      expect(opened().toSorted()).toEqual([gardener.key, recent.key].toSorted());
      // Untouched for a day, or archived, it waits to be opened.
      expect(opened()).not.toContain(main.key);
      expect(opened()).not.toContain(old.key);
      expect(opened()).not.toContain(archived.key);
      // Matter's side carries the turn on; Projects follows each, so the
      // sidebar says from the start how its last turn ended.
      for (const key of [gardener.key, recent.key])
        yield* agents.handles(key, (count) => count === 1);
      const recentStands = yield* seen(recent.key, (agent) => agent?.status !== undefined);
      expect(recentStands?.status?.ended).toEqual({ outcome: "completed" });
    }),
);
