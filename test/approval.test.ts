// Deleting for an agent: what Projects asks the person on Matter's card,
// what it refuses before asking, and that what goes is what they approved,
// as things stand once they answer.
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "@effect/vitest";
import type { PersonAnswer } from "@matter/testing";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as TestClock from "effect/testing/TestClock";
import { projectsService, projectTools } from "../src/service.js";
import { setup } from "./harness.js";
import { working } from "./scripted-agents.js";

/** Projects whose person answers each card with `answer`, which a test may change. */
const answering = (first: PersonAnswer | Effect.Effect<PersonAnswer> = "confirmed") => {
  let answer = first;
  return {
    person: { answer: () => answer },
    answer: (next: typeof answer) => {
      answer = next;
    },
    /** While the person decides, `happens`; then they say yes. */
    meanwhile: <E>(happens: Effect.Effect<unknown, E>) => {
      answer = Effect.as(Effect.orDie(happens), "confirmed" as const);
    },
  };
};

/** Apartment, its person answering as `first`, with a chat at rest. */
const approving = (first?: PersonAnswer) =>
  Effect.gen(function* () {
    const person = answering(first);
    const running = yield* setup(person.person);
    const { chat, asChat } = yield* running.chat(running.project.id);
    return { ...running, person, chat, asChat };
  });
const deleteFor = (
  caller: Effect.Success<ReturnType<typeof approving>>["asMain"],
  target: { project: string } | { chat: string },
) => caller.call(projectTools.delete, { target });

for (const kind of ["project", "chat"] as const) {
  it.effect(`an agent's ${kind} deletion changes nothing before consent or on a no`, () =>
    Effect.gen(function* () {
      const shown = yield* Deferred.make<void>();
      const answer = yield* Deferred.make<PersonAnswer>();
      const running = yield* setup({
        answer: () => Effect.andThen(Deferred.succeed(shown, undefined), Deferred.await(answer)),
      });
      const { agents, project, quark, store } = running;
      const { chat } = yield* running.chat(project.id);
      const target = kind === "project" ? { project: project.id } : { chat: chat.id };
      const before = yield* store;
      const live = yield* quark.read(projectsService.live);
      const deleting = yield* deleteFor(quark.agent, target).pipe(Effect.forkScoped);
      yield* Deferred.await(shown);
      const pending = {
        store: yield* store,
        live: yield* quark.read(projectsService.live),
        deleted: [...agents.deleted],
      };
      yield* Deferred.succeed(answer, "cancelled");
      expect(yield* Effect.flip(Fiber.join(deleting))).toMatchObject({ _tag: "DECLINED" });
      expect(pending).toEqual({ store: before, live, deleted: [] });
      expect(yield* store).toEqual(before);
      expect(yield* quark.read(projectsService.live)).toEqual(live);
      expect(agents.deleted).toEqual([]);
    }),
  );
}

it.effect("lets the main agent delete a chat on the person's yes, in the window's words", () =>
  Effect.gen(function* () {
    const { agents, asMain, chat, quark } = yield* approving();
    expect(yield* deleteFor(asMain, { chat: chat.id })).toEqual({ deleted: { chat: chat.id } });
    expect(quark.asked.at(-1)?.input).toEqual({
      title: "Delete chat “New chat”?",
      danger: true,
      confirmLabel: "Delete",
      rows: [
        { label: "Project", value: "Apartment" },
        { label: "Started", value: expect.any(String) },
      ],
    });
    expect(agents.deleted).toEqual([chat.key]);
  }),
);

it.effect("deletes a project and its working agents while leaving its folder and files", () =>
  Effect.gen(function* () {
    const { agents, chat, main, project, quark, seen, store } = yield* approving();
    const sentinel = join(quark.dataDir, "lease.pdf");
    writeFileSync(sentinel, "The person's file.");
    yield* agents.news(chat.key, { state: working });
    yield* seen(chat.key, (agent) => agent?.status?.settled === false);
    yield* deleteFor(quark.agent, { project: project.id });
    expect(quark.asked.at(-1)?.input).toEqual({
      title: "Delete project “Apartment”?",
      danger: true,
      confirmLabel: "Delete",
      rows: [
        { label: "Its files stay in", value: quark.dataDir },
        { label: "Stops", value: "“New chat”", warn: true },
      ],
    });
    expect(agents.deleted.toSorted()).toEqual([chat.key, main.key].toSorted());
    expect((yield* store).projects).toEqual([]);
    expect(existsSync(sentinel)).toBe(true);
  }),
);

for (const apart of ["40 seconds", "1 hour"] as const)
  it.effect(
    `tells apart on the person's card two chats of one name started ${apart} apart, seconds shown only within one minute`,
    () =>
      Effect.gen(function* () {
        const running = yield* approving("cancelled");
        const { project, quark } = running;
        const started = (target: { chat: string }) =>
          Effect.gen(function* () {
            yield* Effect.flip(deleteFor(quark.agent, target));
            const input = quark.asked.at(-1)?.input;
            return {
              title: input?.title,
              started: input?.rows?.find((row) => row.label === "Started")?.value,
            };
          });
        const review = Effect.gen(function* () {
          const chat = yield* quark.call(projectsService.startChat, { project: project.id });
          yield* quark.call(projectsService.renameChat, { chat: chat.id, title: "Review" });
          return chat;
        });
        const one = yield* review;
        yield* TestClock.adjust(apart);
        const two = yield* review;
        const [first, second] = [
          yield* started({ chat: one.id }),
          yield* started({ chat: two.id }),
        ];
        expect(first.title).toBe(second.title);
        expect(first.started).not.toBe(second.started);
        // A time to the second reads h:mm:ss; to the minute, h:mm.
        for (const each of [first, second])
          expect(/\d:\d\d:\d\d/.test(each.started ?? "")).toBe(apart === "40 seconds");
      }),
  );

it.effect("takes the person's no, with their note, as the refusal, and deletes nothing", () =>
  Effect.gen(function* () {
    const { agents, project, quark, store } = yield* approving({
      decision: "cancelled",
      note: "Keep it for now.",
    });
    const before = yield* store;
    expect(yield* Effect.flip(deleteFor(quark.agent, { project: project.id }))).toMatchObject({
      _tag: "DECLINED",
      note: "Keep it for now.",
    });
    expect(agents.deleted).toEqual([]);
    expect(yield* store).toEqual(before);
  }),
);

it.effect("takes a card left unanswered as the refusal, and deletes nothing", () =>
  Effect.gen(function* () {
    const { agents, project, quark, store } = yield* setup();
    const before = yield* store;
    expect(yield* Effect.flip(deleteFor(quark.agent, { project: project.id }))).toMatchObject({
      _tag: "ACTION_UNCONFIRMED",
    });
    expect(agents.deleted).toEqual([]);
    expect(yield* store).toEqual(before);
  }),
);

it.effect(
  "asks before deleting a chat at work, its card naming what works and that deleting stops it",
  () =>
    Effect.gen(function* () {
      const running = yield* approving();
      const { agents, asMain, chat, main, quark } = running;
      // A main conversation named as a chat is refused before anyone is asked.
      expect(yield* Effect.flip(deleteFor(quark.agent, { chat: main.id }))).toMatchObject({
        _tag: "CHAT_NOT_FOUND",
        id: main.id,
      });
      expect(quark.asked).toEqual([]);
      yield* agents.news(chat.key, { state: working });
      yield* running.seen(chat.key, (agent) => agent?.status?.settled === false);
      yield* deleteFor(asMain, { chat: chat.id });
      expect(quark.asked.at(-1)?.input.rows?.at(-1)).toEqual({
        label: "Stops",
        value: "what it's working on",
        warn: true,
      });
      expect(agents.deleted).toEqual([chat.key]);
    }),
);

const changed = {
  _tag: "DELETION_CHANGED",
  message: "What that would delete changed while the person decided, so nothing went.",
  agentGuidance: "Ask again if it should still go.",
};

it.effect("deletes no chat renamed while the person decides", () =>
  Effect.gen(function* () {
    const { agents, asMain, chat, person, quark, store } = yield* approving();
    person.meanwhile(quark.call(projectsService.renameChat, { chat: chat.id, title: "Kitchen" }));
    expect(yield* Effect.flip(deleteFor(asMain, { chat: chat.id }))).toMatchObject(changed);
    expect(agents.deleted).toEqual([]);
    expect((yield* store).conversations.map((each) => each.id)).toContain(chat.id);
  }),
);

it.effect("deletes no project renamed while the person decides", () =>
  Effect.gen(function* () {
    const { agents, project, person, quark, store } = yield* approving();
    person.meanwhile(
      quark.call(projectsService.editProject, {
        project: project.id,
        name: "Flat",
        mainName: "Reader",
        section: null,
      }),
    );
    expect(yield* Effect.flip(deleteFor(quark.agent, { project: project.id }))).toMatchObject(
      changed,
    );
    expect(agents.deleted).toEqual([]);
    expect((yield* store).projects).toMatchObject([{ id: project.id, name: "Flat" }]);
  }),
);

it.effect("deletes nothing more when the chat went while the person decided", () =>
  Effect.gen(function* () {
    const { agents, asMain, chat, person, quark, store } = yield* approving();
    person.meanwhile(quark.call(projectsService.deleteChat, { chat: chat.id }));
    expect(yield* Effect.flip(deleteFor(asMain, { chat: chat.id }))).toMatchObject({
      _tag: "CHAT_NOT_FOUND",
      id: chat.id,
    });
    expect(agents.deleted).toEqual([chat.key]);
    expect((yield* store).conversations).toHaveLength(1);
  }),
);

it.effect("deletes a chat that started working while the person decided, stopping it", () =>
  Effect.gen(function* () {
    const { agents, asMain, chat, person, quark, seen, store } = yield* approving();
    person.meanwhile(
      Effect.gen(function* () {
        yield* agents.news(chat.key, { state: working });
        yield* seen(chat.key, (agent) => agent?.status?.settled === false);
      }),
    );
    yield* deleteFor(asMain, { chat: chat.id });
    expect(agents.deleted).toEqual([chat.key]);
    expect(quark.asked).toHaveLength(1);
    expect((yield* store).conversations.map((each) => each.id)).not.toContain(chat.id);
  }),
);

it.effect("deletes what the person approved, though the agent that asked went meanwhile", () =>
  Effect.gen(function* () {
    const { agents, chat, person, quark, store } = yield* approving();
    // Titled, it isn't the untitled chat a new one opens again.
    yield* quark.call(projectsService.renameChat, { chat: chat.id, title: "Kitchen" });
    const asker = yield* quark.call(projectsService.startChat, { project: chat.project });
    person.meanwhile(quark.call(projectsService.deleteChat, { chat: asker.id }));
    // Who asked decides nothing: the person's yes to what the card named does.
    expect(yield* deleteFor(quark.ownAgent(asker.key), { chat: chat.id })).toEqual({
      deleted: { chat: chat.id },
    });
    expect(agents.deleted.toSorted()).toEqual([asker.key, chat.key].toSorted());
    expect((yield* store).conversations.map((each) => each.kind)).toEqual(["main"]);
  }),
);
