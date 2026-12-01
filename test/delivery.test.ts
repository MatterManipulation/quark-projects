// What reaches an agent through Projects: each conversation's budget of
// automatic messages, held past it until the person writes or continues, and
// each agent's own order, a message that can't go holding only its own.

import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import Database from "better-sqlite3";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import { AUTOMATIC_TURNS, MESSAGE_CHARS } from "../src/model.js";
import { projectsService, projectTools } from "../src/service.js";
import { from, setup } from "./harness.js";
import { failure } from "./scripted-agents.js";

it.effect(
  "holds what reaches the main agent once its automatic turns are spent, until the person writes or continues",
  () =>
    Effect.gen(function* () {
      const { agents, chat: newChat, kept, main, project, quark } = yield* setup();
      const { chat, asChat } = yield* newChat(project.id);
      const write = (text: string) =>
        asChat.call(projectTools.message, { to: { project: project.id }, text });
      const peer = (text: string) => from({ chat: chat.id }, text);
      const paused = (is: boolean) =>
        kept(({ conversations }) =>
          conversations.some((each) => each.id === main.id && each.paused === is),
        );
      for (let n = 0; n < AUTOMATIC_TURNS; n++)
        expect(yield* write(`Review ${n}`)).toMatchObject({ held: false });
      expect(yield* write("One more")).toMatchObject({ held: true });
      yield* paused(true);
      expect(yield* agents.toldAll(main.key, AUTOMATIC_TURNS)).toHaveLength(AUTOMATIC_TURNS);
      // The person writes in the main conversation: what waited goes.
      yield* agents.personWrites(main.key, "Go on");
      expect((yield* agents.toldAll(main.key, AUTOMATIC_TURNS + 1)).at(-1)).toBe(peer("One more"));
      yield* paused(false);
      // Spent again, the person's Continue lets it go.
      for (let n = 0; n < AUTOMATIC_TURNS; n++) yield* write(`Again ${n}`);
      expect(yield* write("Held")).toMatchObject({ held: true });
      yield* paused(true);
      yield* quark.call(projectsService.continue, { conversation: main.id });
      expect((yield* agents.toldAll(main.key, 2 * AUTOMATIC_TURNS + 2)).at(-1)).toBe(peer("Held"));
      yield* paused(false);
    }),
);

it.effect("keeps what couldn't reach the main agent, with why, until Try again", () =>
  Effect.gen(function* () {
    const { agents, chat: newChat, live, main, project, quark, seen } = yield* setup();
    const { chat, asChat } = yield* newChat(project.id);
    agents.refuseTell.set(
      main.key,
      failure("AGENT_JOURNAL_FAILED", "The journal can't be written."),
    );
    expect(
      yield* asChat.call(projectTools.message, { to: { project: project.id }, text: "Status?" }),
    ).toMatchObject({ held: false });
    yield* seen(main.key, (agent) => agent?.problem?.code === "AGENT_JOURNAL_FAILED");
    expect((yield* live).agents[main.key]?.problem?.message).toBe("The journal can't be written.");
    yield* quark.call(projectsService.retry, { conversation: main.id });
    expect(yield* agents.told(main.key)).toEqual([from({ chat: chat.id }, "Status?")]);
    expect((yield* live).agents[main.key]?.problem).toBeUndefined();
  }),
);

it.effect("holds a failed delivery only on its receiving chat, with Try again", () =>
  Effect.gen(function* () {
    const { agents, asMain, main, project, quark, seen, chat: newChat } = yield* setup();
    const { chat: stuck } = yield* newChat(project.id, "Lease");
    const { chat: other } = yield* newChat(project.id, "Plan");
    agents.refuseTell.set(stuck.key, failure("AGENT_JOURNAL_FAILED", "Its journal is full."));
    yield* asMain.call(projectTools.message, { to: { chat: stuck.id }, text: "Clause 4." });
    yield* seen(stuck.key, (agent) => agent?.problem?.code === "AGENT_JOURNAL_FAILED");
    yield* asMain.call(projectTools.message, { to: { chat: other.id }, text: "Plan it." });
    expect(yield* agents.toldAll(other.key, 1)).toHaveLength(1);
    expect((yield* quark.read(projectsService.live)).agents[main.key]?.problem).toBeUndefined();
    yield* quark.call(projectsService.retry, { conversation: stuck.id });
    expect(yield* agents.toldAll(stuck.key, 1)).toHaveLength(1);
    yield* seen(stuck.key, (agent) => agent?.problem === undefined);
  }),
);

it.effect("lets main and chat agents message each other on independent receiving budgets", () =>
  Effect.gen(function* () {
    const { agents, asMain, main, project, quark, chat: newChat } = yield* setup();
    const { chat, asChat } = yield* newChat(project.id);
    for (let n = 0; n < AUTOMATIC_TURNS; n++)
      yield* asMain.call(projectTools.message, { to: { chat: chat.id }, text: `Review ${n}` });
    expect(
      yield* asMain.call(projectTools.message, { to: { chat: chat.id }, text: "Held." }),
    ).toMatchObject({ held: true });
    yield* agents.toldAll(chat.key, AUTOMATIC_TURNS);
    expect(
      yield* asChat.call(projectTools.message, { to: { project: project.id }, text: "Status?" }),
    ).toMatchObject({ held: false });
    expect(yield* agents.toldAll(main.key, 1)).toEqual([from({ chat: chat.id }, "Status?")]);
    yield* quark.call(projectsService.continue, { conversation: chat.id });
    expect((yield* agents.toldAll(chat.key, AUTOMATIC_TURNS + 1)).at(-1)).toBe(
      from({ project: project.id }, "Held."),
    );
  }),
);

it.effect(
  "refuses words that wouldn't fit one message as signed, before they wait, then sends the next",
  () =>
    Effect.gen(function* () {
      const { agents, chat: newChat, main, project } = yield* setup();
      const { chat, asChat } = yield* newChat(project.id);
      const refused = yield* Effect.flip(
        asChat.call(projectTools.message, {
          to: { project: project.id },
          text: "x".repeat(MESSAGE_CHARS),
        }),
      );
      const writer = { chat: chat.id };
      expect(refused).toMatchObject({
        _tag: "MESSAGE_INVALID",
        room: MESSAGE_CHARS - from(writer, "").length,
      });
      yield* asChat.call(projectTools.message, {
        to: { project: project.id },
        text: "Read the lease.",
      });
      expect(yield* agents.toldAll(main.key, 1)).toEqual([from(writer, "Read the lease.")]);
    }),
);

/** What waits in `projects.db` to reach an agent, read as another program would. */
const waiting = (dataDir: string) => {
  const db = new Database(join(dataDir, "projects.db"));
  try {
    return db.prepare("SELECT id, text FROM outbox ORDER BY seq").all() as {
      id: string;
      text: string;
    }[];
  } finally {
    db.close();
  }
};

it.effect("sends queued messages to a chat in the order they were written", () =>
  Effect.gen(function* () {
    const { agents, asMain, project, quark, chat: newChat } = yield* setup();
    const { chat } = yield* newChat(project.id);
    const held = yield* agents.holdTell(chat.key);
    yield* asMain.call(projectTools.message, { to: { chat: chat.id }, text: "First." });
    yield* Deferred.await(held.reached);
    for (const text of ["Second.", "Third."])
      yield* asMain.call(projectTools.message, { to: { chat: chat.id }, text });
    const reader = { project: project.id };
    expect(waiting(quark.dataDir).map((each) => each.text)).toEqual(
      ["First.", "Second.", "Third."].map((text) => from(reader, text)),
    );
    yield* Deferred.succeed(held.release, undefined);
    expect(yield* agents.toldAll(chat.key, 3)).toEqual(
      ["First.", "Second.", "Third."].map((text) => from({ project: project.id }, text)),
    );
  }),
);

it.effect(
  "sends a message Matter took but couldn't answer for again under the ID it went with, so it arrives once",
  () =>
    Effect.gen(function* () {
      const { agents, chat: newChat, main, project, quark, seen } = yield* setup();
      const { chat, asChat } = yield* newChat(project.id);
      agents.failAfterTell.set(main.key, failure("AGENT_UNREACHABLE", "Matter didn't answer."));
      yield* asChat.call(projectTools.message, { to: { project: project.id }, text: "Status?" });
      yield* seen(main.key, (agent) => agent?.problem?.code === "AGENT_UNREACHABLE");
      yield* quark.call(projectsService.retry, { conversation: main.id });
      yield* quark.restart;
      yield* quark.call(projectsService.openConversation, { conversation: main.id });
      yield* seen(main.key, (agent) => agent?.status !== undefined);
      expect(yield* agents.told(main.key)).toEqual([from({ chat: chat.id }, "Status?")]);
      expect(waiting(quark.dataDir)).toEqual([]);
    }),
);

it.effect(
  "sends everything that waited for an agent as Projects starts again, in order, once, each as its writer's",
  () =>
    Effect.gen(function* () {
      const { agents, chat: newChat, main, project, quark } = yield* setup();
      const { chat, asChat } = yield* newChat(project.id);
      const peer = (text: string) => from({ chat: chat.id }, text);
      // Matter takes the first slowly, and Projects stops before it has.
      const held = yield* agents.holdTell(main.key);
      for (const text of ["One.", "Two.", "Three."])
        yield* asChat.call(projectTools.message, { to: { project: project.id }, text });
      yield* Deferred.await(held.reached);
      yield* quark.stop;
      expect(waiting(quark.dataDir)).toHaveLength(3);
      yield* quark.restart;
      expect(yield* agents.toldAll(main.key, 3)).toEqual([
        peer("One."),
        peer("Two."),
        peer("Three."),
      ]);
      // Each still goes as its writer's, as Matter stamped the chat's agent.
      const writers = yield* agents.writers(main.key, 3);
      expect(writers[0]).toMatchObject({ kind: "quark", name: chat.key });
      expect(writers).toEqual([writers[0], writers[0], writers[0]]);
      yield* quark.restart;
      yield* quark.until(projectsService.live, ({ agents: all }) => all[main.key] !== undefined);
      expect(yield* agents.told(main.key)).toHaveLength(3);
    }),
);

it.effect("sends what Continue let go, though nothing else would send it", () =>
  Effect.gen(function* () {
    const { agents, chat: newChat, main, project, quark } = yield* setup();
    const { chat, asChat } = yield* newChat(project.id);
    const peer = (text: string) => from({ chat: chat.id }, text);
    const write = (text: string) =>
      asChat.call(projectTools.message, { to: { project: project.id }, text });
    for (let n = 0; n < AUTOMATIC_TURNS; n++) yield* write(`R${n}`);
    expect(yield* write("Held one.")).toMatchObject({ held: true });
    expect(yield* write("Held two.")).toMatchObject({ held: true });
    yield* agents.toldAll(main.key, AUTOMATIC_TURNS);
    // Try again waits for what is on its way: after it, only held messages wait.
    yield* quark.call(projectsService.retry, { conversation: main.id });
    expect(waiting(quark.dataDir)).toHaveLength(2);
    // Started again, nothing is on its way: only Continue sends them.
    yield* quark.restart;
    yield* quark.call(projectsService.openConversation, { conversation: main.id });
    yield* quark.call(projectsService.continue, { conversation: main.id });
    expect((yield* agents.toldAll(main.key, AUTOMATIC_TURNS + 2)).slice(-2)).toEqual([
      peer("Held one."),
      peer("Held two."),
    ]);
    expect(yield* write("Fresh.")).toMatchObject({ held: false });
  }),
);
