import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import Database from "better-sqlite3";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import { projectsService, projectTools } from "../src/service.js";
import { setup } from "./harness.js";
import { failure } from "./scripted-agents.js";

/** What waits in `projects.db` to reach an agent, read as another program would. */
const outboxOf = (dataDir: string) => {
  const db = new Database(join(dataDir, "projects.db"));
  try {
    return db.prepare("SELECT id FROM outbox").all();
  } finally {
    db.close();
  }
};

it.effect("takes no message from a chat that goes, so none reaches another agent after", () =>
  Effect.gen(function* () {
    const { agents, chat: newChat, main, project, quark } = yield* setup();
    // A chat that goes writes to no one either.
    const { chat, asChat } = yield* newChat(project.id);
    const going = yield* agents.holdDelete(chat.key);
    const deletingChat = yield* Effect.forkChild(
      quark.call(projectsService.deleteChat, { chat: chat.id }),
    );
    yield* Deferred.await(going.reached);
    expect(
      yield* Effect.flip(
        asChat.call(projectTools.message, { to: { project: project.id }, text: "Before I go." }),
      ),
    ).toMatchObject({ _tag: "CHAT_DELETING" });
    yield* Deferred.succeed(going.release, undefined);
    yield* Fiber.join(deletingChat);
    expect(yield* agents.told(main.key)).toEqual([]);
    expect(outboxOf(quark.dataDir)).toEqual([]);
  }),
);

it.effect(
  "refuses a message to a chat or project that is being deleted, so none is thrown away",
  () =>
    Effect.gen(function* () {
      const { agents, asMain, chat: newChat, main, project, quark } = yield* setup();
      const { chat } = yield* newChat(project.id);
      const going = yield* agents.holdDelete(chat.key);
      const deletingChat = yield* Effect.forkChild(
        quark.call(projectsService.deleteChat, { chat: chat.id }),
      );
      yield* Deferred.await(going.reached);
      const toChat = yield* asMain
        .call(projectTools.message, { to: { chat: chat.id }, text: "Still there?" })
        .pipe(Effect.match({ onFailure: (failure) => failure, onSuccess: () => "written" }));
      const waitingThen = outboxOf(quark.dataDir);
      yield* Deferred.succeed(going.release, undefined);
      yield* Fiber.join(deletingChat);
      expect(toChat).toMatchObject({ _tag: "CHAT_DELETING" });
      expect(waitingThen).toEqual([]);
      // The whole project going: its main agent takes nothing either.
      const held = yield* agents.holdDelete(main.key);
      const deletingProject = yield* Effect.forkChild(
        quark.call(projectsService.deleteProject, { project: project.id }),
      );
      yield* Deferred.await(held.reached);
      const toProject = yield* quark.agent
        .call(projectTools.message, { to: { project: project.id }, text: "Hi" })
        .pipe(Effect.match({ onFailure: (failure) => failure, onSuccess: () => "written" }));
      const waitingNow = outboxOf(quark.dataDir);
      yield* Deferred.succeed(held.release, undefined);
      yield* Fiber.join(deletingProject);
      expect(toProject).toMatchObject({ _tag: "PROJECT_DELETING" });
      expect(waitingNow).toEqual([]);
    }),
);

it.effect("refuses what would start an agent while its project goes, so none outlives it", () =>
  Effect.gen(function* () {
    const { agents, main, project, quark, chat: newChat, store } = yield* setup();
    const { chat } = yield* newChat(project.id, "Lease");
    const held = yield* agents.holdDelete(chat.key);
    const going = yield* Effect.forkChild(
      quark.call(projectsService.deleteProject, { project: project.id }),
    );
    yield* Deferred.await(held.reached);
    // It isn't put to the person, or deleted, again while it goes.
    const deleting = { _tag: "PROJECT_DELETING", message: "That project is being deleted." };
    expect(
      yield* Effect.flip(
        quark.agent.call(projectTools.delete, { target: { project: project.id } }),
      ),
    ).toMatchObject(deleting);
    expect(quark.asked).toEqual([]);
    expect(
      yield* Effect.flip(quark.call(projectsService.deleteProject, { project: project.id })),
    ).toMatchObject(deleting);
    expect(
      yield* Effect.flip(quark.call(projectsService.startChat, { project: project.id })),
    ).toMatchObject(deleting);
    yield* Deferred.succeed(held.release, undefined);
    yield* Fiber.join(going);
    expect(agents.deleted.toSorted()).toEqual([main.key, chat.key].toSorted());
    expect(agents.made.size).toBe(0);
    expect((yield* store).projects).toEqual([]);
  }),
);

it.effect("deletes a working chat, stopping its agent, and opens nothing of it meanwhile", () =>
  Effect.gen(function* () {
    const { agents, chat: newChat, project, quark, seen, store } = yield* setup();
    const { chat } = yield* newChat(project.id);
    yield* agents.personWrites(chat.key, "Price the oak.");
    yield* seen(chat.key, (agent) => agent?.status?.settled === false);
    // Both at work: deleting goes on, its agents' deletion stopping them.
    const held = yield* agents.holdDelete(chat.key);
    const deleting = yield* Effect.forkChild(
      quark.call(projectsService.deleteChat, { chat: chat.id }),
    );
    yield* Deferred.await(held.reached);
    expect(agents.deleted).toEqual([]);
    expect((yield* store).conversations.map((each) => each.id)).toContain(chat.id);
    // While its agents go, nothing of it opens or starts, and it isn't deleted twice.
    const going = { _tag: "CHAT_DELETING" };
    expect(
      yield* Effect.flip(quark.call(projectsService.openConversation, { conversation: chat.id })),
    ).toMatchObject(going);
    expect(
      yield* Effect.flip(quark.call(projectsService.deleteChat, { chat: chat.id })),
    ).toMatchObject(going);
    yield* Deferred.succeed(held.release, undefined);
    yield* Fiber.join(deleting);
    expect(agents.deleted).toEqual([chat.key]);
    expect((yield* store).conversations.map((each) => each.kind)).toEqual(["main"]);
  }),
);

it.effect(
  "a chat whose deletion failed stays, the failure its call's, and goes when deleted again",
  () =>
    Effect.gen(function* () {
      const { agents, chat: newChat, live, project, quark, store } = yield* setup();
      const { chat } = yield* newChat(project.id);
      const locked = failure("AGENT_DELETE_FAILED", "Its journal is locked.");
      agents.refuseDelete.set(chat.key, locked);
      expect(
        yield* Effect.flip(quark.call(projectsService.deleteChat, { chat: chat.id })),
      ).toMatchObject({ _tag: "AGENT_DELETE_FAILED" });
      expect(agents.deleted).toEqual([]);
      const shown = Effect.map(store, ({ conversations }) =>
        conversations.find((each) => each.id === chat.id),
      );
      expect(yield* shown).toMatchObject({ kind: "chat" });
      yield* quark.call(projectsService.deleteChat, { chat: chat.id });
      expect(agents.deleted).toEqual([chat.key]);
      expect(yield* shown).toBeUndefined();
      expect((yield* live).agents[chat.key]).toBeUndefined();
    }),
);

it.effect("lets go of each agent of a project as it goes, before Projects stops", () =>
  Effect.gen(function* () {
    const { agents, chat: newChat, main, project, quark } = yield* setup();
    const { chat } = yield* newChat(project.id);
    for (const key of [main.key, chat.key])
      expect(yield* agents.handles(key, (count) => count > 0)).toBe(1);
    yield* quark.call(projectsService.deleteProject, { project: project.id });
    for (const key of [main.key, chat.key]) expect(yield* agents.handles(key, () => true)).toBe(0);
  }),
);

// Fails if each closed chat reads the list again: it reads the record of every
// agent of every project, so a project of many chats took seconds to go.
it.effect("deletes a project of closed chats reading Matter's list of agents once", () =>
  Effect.gen(function* () {
    const { agents, chat: newChat, main, project, quark } = yield* setup();
    const keys = [main.key];
    for (const title of ["Lease", "Deposit", "Keys"])
      keys.push((yield* newChat(project.id, title)).chat.key);
    // Started again a day later, Projects opens none of them.
    yield* TestClock.adjust("25 hours");
    yield* quark.restart;
    yield* agents.handles(main.key, (count) => count === 0);
    const before = agents.listed.length;
    yield* quark.call(projectsService.deleteProject, { project: project.id });
    expect(agents.listed.slice(before)).toHaveLength(1);
    expect(agents.deleted.toSorted()).toEqual(keys.toSorted());
    expect(agents.made.size).toBe(0);
  }),
);

it.effect("forgets a deleted chat's queued messages and agent across a restart", () =>
  Effect.gen(function* () {
    const { agents, asMain, project, quark, seen, chat: newChat } = yield* setup();
    const { chat } = yield* newChat(project.id);
    agents.refuseTell.set(chat.key, failure("AGENT_JOURNAL_FAILED", "Its journal is full."));
    yield* asMain.call(projectTools.message, { to: { chat: chat.id }, text: "Review it." });
    yield* seen(chat.key, (agent) => agent?.problem?.code === "AGENT_JOURNAL_FAILED");
    expect(outboxOf(quark.dataDir)).toHaveLength(1);
    yield* quark.call(projectsService.deleteChat, { chat: chat.id });
    expect(agents.deleted).toEqual([chat.key]);
    expect(outboxOf(quark.dataDir)).toEqual([]);
    expect((yield* quark.read(projectsService.live)).agents[chat.key]).toBeUndefined();
    const before = agents.opens.length;
    yield* quark.restart;
    expect(outboxOf(quark.dataDir)).toEqual([]);
    expect(
      (yield* quark.read(projectsService.state)).conversations.map((each) => each.id),
    ).not.toContain(chat.id);
    expect(agents.made.has(chat.key)).toBe(false);
    expect(agents.opens.slice(before).map((each) => each.key)).not.toContain(chat.key);
    expect(yield* agents.told(chat.key)).toEqual([]);
  }),
);

it.effect("opens none of a project's conversations again while it goes", () =>
  Effect.gen(function* () {
    const { agents, chat: newChat, main, project, quark } = yield* setup();
    const { chat } = yield* newChat(project.id);
    const held = yield* agents.holdDelete(main.key);
    const going = yield* Effect.forkChild(
      quark.call(projectsService.deleteProject, { project: project.id }),
    );
    yield* Deferred.await(held.reached);
    expect(agents.deleted.toSorted()).toEqual([chat.key].toSorted());
    const opened = agents.opens.length;
    const deleting = { _tag: "PROJECT_DELETING" };
    expect(
      yield* Effect.flip(quark.call(projectsService.openConversation, { conversation: chat.id })),
    ).toMatchObject(deleting);
    expect(agents.opens).toHaveLength(opened);
    yield* Deferred.succeed(held.release, undefined);
    yield* Fiber.join(going);
    expect(agents.made.size).toBe(0);
  }),
);

it.effect(
  "shows nothing on an agent when Matter's agents are away, as that isn't its failure",
  () =>
    Effect.gen(function* () {
      const { agents, live, main, project, quark } = yield* setup();
      // Got again for new rules, Matter refuses for now: once the edit is done,
      // its attempt is over, and the agent shows nothing of it.
      agents.refuseOpen.set(main.key, failure("AGENTS_UNAVAILABLE", "Matter's agents stopped."));
      yield* quark.call(projectsService.setInstructions, {
        project: project.id,
        instructions: "Ask first.",
      });
      expect(agents.refuseOpen.has(main.key)).toBe(false);
      expect((yield* live).agents[main.key]?.problem).toBeUndefined();
    }),
);
