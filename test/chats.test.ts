// A project's chats as the person and their agents have them: started,
// titled and named, kept in the rail, forked, and their latest answers.

import { expect, it } from "@effect/vitest";
import type { AgentEngine } from "@matter/sdk";
import { Forks } from "@matter/sdk/backend";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { projectsService } from "../src/service.js";
import { setup } from "./harness.js";
import { idle, turnEnd, working } from "./scripted-agents.js";

/** Who the person's search says wrote each line it found for `query`. */
const authorsOf = (quark: Effect.Success<ReturnType<typeof setup>>["quark"], query: string) =>
  Effect.map(quark.call(projectsService.search, { query }), ({ found }) =>
    found.flatMap(({ lines }) => lines.map((line) => line.author)),
  );

it.effect(
  "starts a chat beside the main conversation on the main agent's engine, titled from the person's first words, one untitled at a time",
  () =>
    Effect.gen(function* () {
      const { agents, chat: newChat, kept, main, project, quark, seen } = yield* setup();
      yield* agents.news(main.key, { state: { ...idle, engine: "codex" } });
      yield* seen(main.key, (agent) => agent?.status?.engine === "codex");
      yield* quark.call(projectsService.addItems, {
        project: project.id,
        items: [{ kind: "link", url: "https://example.com/lease" }],
      });
      const { chat } = yield* newChat(project.id);
      expect(chat).toMatchObject({ kind: "chat", name: "New chat", titled: false });
      expect(agents.made.get(chat.key)).toMatchObject({
        name: "Codex",
        engine: "codex",
        place: "Apartment › New chat",
      });
      expect(agents.made.get(chat.key)?.instructions).toContain("Keep costs under 2000.");
      expect(agents.made.get(chat.key)?.instructions).toContain("https://example.com/lease");
      // Untitled, it's the one a new chat opens again.
      expect((yield* quark.call(projectsService.startChat, { project: project.id })).id).toBe(
        chat.id,
      );
      // Words Stop gave back to the box name nothing: the first that reached its agent do.
      yield* agents.news(chat.key, {
        entries: [
          {
            kind: "message",
            id: "w0",
            at: 49,
            from: { kind: "person" },
            text: "Never mind",
            delivery: { state: "returning" },
          },
        ],
      });
      // Words still on their way name nothing; the same message, once its
      // agent has it, does.
      const message = {
        kind: "message" as const,
        id: "w1",
        at: 50,
        from: { kind: "person" as const },
        text: "Kitchen budget\nWhat does oak cost?",
      };
      yield* agents.news(chat.key, {
        state: working,
        entries: [{ ...message, delivery: { state: "sending" } }],
      });
      yield* agents.news(chat.key, { entries: turnEnd("u0", "completed", "On its way.", 51) });
      yield* seen(chat.key, (agent) => agent?.answer?.text === "On its way.");
      expect(
        (yield* quark.read(projectsService.state)).conversations.find(
          (each) => each.id === chat.id,
        ),
      ).toMatchObject({ name: "New chat", titled: false });
      yield* agents.news(chat.key, {
        entries: [{ ...message, delivery: { state: "accepted", turn: "x1" } }],
      });
      const titled = yield* kept(({ conversations }) =>
        conversations.some((each) => each.id === chat.id && each.kind === "chat" && each.titled),
      );
      expect(titled.conversations.find((each) => each.id === chat.id)?.name).toBe("Kitchen budget");
      // Its title is where its agent works.
      yield* agents.madeAs(chat.key, (made) => made?.place === "Apartment › Kitchen budget");
      yield* quark.call(projectsService.renameChat, { chat: chat.id, title: "Kitchen" });
      expect(agents.made.get(chat.key)?.place).toBe("Apartment › Kitchen");
      expect((yield* quark.call(projectsService.startChat, { project: project.id })).id).not.toBe(
        chat.id,
      );
    }),
);

it.effect.each([
  { engine: "codex", name: "Codex" },
  { engine: "opencode", name: "OpenCode" },
  { engine: "pi", name: "Pi" },
] satisfies { engine: AgentEngine; name: string }[])(
  "names a chat's agent by the engine it runs on now, $engine: a switch reaches its name, which Matter names its messages by, and its search authors",
  ({ engine, name }) =>
    Effect.gen(function* () {
      const { agents, chat: newChat, main, project, quark, seen } = yield* setup();
      const { chat } = yield* newChat(project.id);
      expect(agents.made.get(chat.key)).toMatchObject({
        name: "Claude",
        place: "Apartment › New chat",
      });
      expect(agents.made.get(main.key)).toMatchObject({ name: "Reader", place: "Apartment" });
      expect(agents.made.get(chat.key)?.instructions).toContain('You are "Reader",');
      yield* agents.news(chat.key, {
        state: idle,
        entries: turnEnd("u1", "completed", "Oak is dear."),
      });
      yield* seen(chat.key, (agent) => agent?.answer?.text === "Oak is dear.");
      expect(yield* authorsOf(quark, "dear")).toEqual(["Claude"]);

      yield* agents.news(chat.key, { state: { ...idle, engine } });
      yield* agents.madeAs(chat.key, (made) => made?.name === name);
      // The window's open waits for the one under way: the journal it reads again goes first.
      yield* quark.call(projectsService.openConversation, { conversation: chat.id });
      // Its journal read again on the switch, its lines go under its new name.
      yield* agents.news(chat.key, { entries: turnEnd("u2", "completed", "Noted.", 20) });
      yield* seen(chat.key, (agent) => agent?.answer?.text === "Noted.");
      expect(yield* authorsOf(quark, "dear")).toEqual([name]);
      // The main agent's name is the person's, whatever it runs on.
      yield* agents.news(main.key, { state: { ...idle, engine } });
      yield* seen(main.key, (agent) => agent?.status?.engine === engine);
      expect(agents.made.get(main.key)?.name).toBe("Reader");
    }),
);

it.effect("names an agent by the engine it ends on, however quickly it was switched back", () =>
  Effect.gen(function* () {
    const { agents, chat: newChat, project, quark } = yield* setup();
    const { chat } = yield* newChat(project.id);
    // Matter is slow to take the first switch's name.
    const first = yield* agents.holdOpen(chat.key);
    yield* agents.news(chat.key, { state: { ...idle, engine: "codex" } });
    expect(yield* Deferred.await(first.reached)).toMatchObject({ name: "Codex" });
    yield* agents.news(chat.key, { state: { ...idle, engine: "claude" } });
    yield* Deferred.succeed(first.release, undefined);
    // The window's open waits for those under way.
    yield* quark.call(projectsService.openConversation, { conversation: chat.id });
    expect(agents.made.get(chat.key)?.name).toBe("Claude");
  }),
);

it.effect(
  "keeps each conversation's latest answer, its start when long, and when it answered, read again after a restart",
  () =>
    Effect.gen(function* () {
      const { agents, chat: newChat, live, main, project, quark, seen } = yield* setup();
      yield* agents.news(main.key, {
        state: idle,
        entries: turnEnd("u1", "completed", "Six rooms."),
      });
      expect((yield* seen(main.key, (agent) => agent?.answer !== undefined))?.answer).toEqual({
        text: "Six rooms.",
        at: 11,
      });
      const { chat } = yield* newChat(project.id);
      yield* agents.news(chat.key, {
        state: idle,
        entries: turnEnd("u2", "completed", "Chatting.", 20),
      });
      expect((yield* seen(chat.key, (agent) => agent?.answer !== undefined))?.answer).toEqual({
        text: "Chatting.",
        at: 21,
      });
      yield* agents.news(main.key, {
        state: idle,
        entries: turnEnd("u3", "completed", "x".repeat(700), 30),
      });
      const long = { text: `${"x".repeat(600)}…`, at: 31 };
      yield* seen(main.key, (agent) => agent?.answer?.at === 31);
      expect((yield* live).agents[main.key]?.answer).toEqual(long);
      // A turn stopped before a word takes nothing away: read again whole
      // after the restart, the journal it ends gives the answer before it.
      yield* agents.news(main.key, {
        state: idle,
        entries: turnEnd("u4", "cancelled", undefined, 40),
      });
      yield* agents.news(chat.key, { entries: turnEnd("u5", "completed", "Still here.", 50) });
      yield* seen(chat.key, (agent) => agent?.answer?.text === "Still here.");
      // Opened again as they're shown, each reads its journal whole.
      yield* quark.restart;
      yield* quark.call(projectsService.openConversation, { conversation: chat.id });
      yield* quark.call(projectsService.openConversation, { conversation: main.id });
      yield* seen(chat.key, (agent) => agent?.answer?.text === "Still here.");
      yield* seen(main.key, (agent) => agent?.answer !== undefined);
      expect((yield* live).agents[main.key]?.answer).toEqual(long);
      yield* quark.call(projectsService.deleteProject, { project: project.id });
      expect((yield* live).agents).toEqual({});
    }),
);

it.effect("archives a chat only at rest and brings it back when work starts", () =>
  Effect.gen(function* () {
    const { agents, chat: newChat, project, quark, seen, kept } = yield* setup();
    const { chat } = yield* newChat(project.id);
    yield* agents.personWrites(chat.key, "Work on it.");
    yield* seen(chat.key, (agent) => agent?.status?.settled === false);
    expect(
      yield* Effect.flip(
        quark.call(projectsService.keep, { item: { kind: "chat", id: chat.id }, as: "archived" }),
      ),
    ).toMatchObject({ _tag: "CHAT_WORKING" });
    yield* agents.finish(chat.key, "completed", "Done.");
    yield* seen(chat.key, (agent) => agent?.status?.settled === true);
    yield* quark.call(projectsService.keep, {
      item: { kind: "chat", id: chat.id },
      as: "archived",
    });
    expect(
      (yield* quark.read(projectsService.state)).conversations.find((each) => each.id === chat.id),
    ).toMatchObject({ kept: { as: "archived" } });
    yield* agents.news(chat.key, { state: working });
    yield* kept(({ conversations }) =>
      conversations.some((each) => each.id === chat.id && each.kind === "chat" && !each.kept),
    );
  }),
);

it.effect(
  "brings back an archived chat whose journal, read again whole, holds the person's new message and its finished turn, and not for history read again",
  () =>
    Effect.gen(function* () {
      const { agents, chat: newChat, kept, project, quark, seen } = yield* setup();
      const { chat } = yield* newChat(project.id);
      yield* agents.personWrites(chat.key, "Movers for the 3rd", 30);
      yield* agents.finish(chat.key, "completed", "Booked.");
      yield* seen(chat.key, (agent) => agent?.answer?.text === "Booked.");
      yield* quark.call(projectsService.keep, {
        item: { kind: "chat", id: chat.id },
        as: "archived",
      });
      // Its history read again brings nothing back: a later answer, heard after it, finds it archived.
      const before = agents.journal(chat.key);
      yield* agents.reopened(chat.key, before);
      yield* agents.news(chat.key, { entries: turnEnd("late", "completed", "Noted.", 40) });
      yield* seen(chat.key, (agent) => agent?.answer?.text === "Noted.");
      const read = yield* quark.read(projectsService.state);
      expect(read.conversations.find((each) => each.id === chat.id)).toMatchObject({
        kept: { as: "archived" },
      });
      // Read again whole with the person's new message and its finished turn, never seen working.
      const turn = "turn-late";
      yield* agents.reopened(chat.key, {
        ...before,
        entries: [
          ...before.entries,
          { kind: "start", id: "s-late", at: 50, turn },
          {
            kind: "message",
            id: "p2",
            at: 50,
            from: { kind: "person" },
            text: "And a van?",
            delivery: { state: "accepted", turn },
          },
          ...turnEnd(turn, "completed", "Yes.", 51),
        ],
      });
      yield* kept(({ conversations }) =>
        conversations.some((each) => each.id === chat.id && !("kept" in each && each.kept)),
      );
    }),
);

it.effect(
  "keeps the person's fork of a project's agent as a chat titled after where it was forked, its agent Matter's to make, never made afresh",
  () =>
    Effect.gen(function* () {
      const { agents, chat: newChat, project, live, quark, seen, store } = yield* setup();
      const { chat } = yield* newChat(project.id, "Oak prices");
      const place = yield* quark.call(Forks.fork, {
        from: chat.key,
        name: "Claude",
        summary: false,
      });
      expect(place).toEqual({
        key: place.key,
        name: "Claude",
        place: "Apartment › Copy of Oak prices",
      });
      const forked = (yield* store).conversations.find((each) => each.key === place.key);
      expect(forked).toMatchObject({ kind: "chat", name: "Copy of Oak prices", titled: true });
      if (forked?.kind !== "chat") throw new Error("No fork");
      // Opened before Matter made it: the chat says so, and nothing is made.
      expect(
        yield* Effect.flip(
          quark.call(projectsService.openConversation, { conversation: forked.id }),
        ),
      ).toMatchObject({ _tag: "FORK_NOT_MADE" });
      expect(agents.made.has(place.key)).toBe(false);
      expect((yield* live).agents[place.key]?.problem).toEqual({
        code: "FORK_NOT_MADE",
        message: "Matter couldn't start the new chat.",
        guidance: "Try again, or delete this chat.",
      });
      // After a restart too, as it's shown.
      yield* quark.restart;
      yield* Effect.ignore(
        quark.call(projectsService.openConversation, { conversation: forked.id }),
      );
      yield* seen(place.key, (agent) => agent?.problem?.code === "FORK_NOT_MADE");
      expect(agents.made.has(place.key)).toBe(false);
      // Matter made it: Try again finds it, and gives it its place in the project.
      const parent = agents.made.get(chat.key);
      if (!parent) throw new Error("No chat agent");
      yield* agents.matterMade(place.key, { ...parent, name: "Claude" });
      yield* quark.call(projectsService.retry, { conversation: forked.id });
      expect((yield* live).agents[place.key]?.problem).toBeUndefined();
      expect(agents.made.get(place.key)?.place).toBe("Apartment › Copy of Oak prices");
      expect(agents.made.get(place.key)?.place).not.toBe(parent.place);
      // Found, it is the chat's agent from then on: shown after a restart, it opens as any other.
      const opened = agents.opens.length;
      yield* quark.restart;
      yield* quark.call(projectsService.openConversation, { conversation: forked.id });

      const now = yield* seen(place.key, (agent) => agent?.status !== undefined);
      expect(now?.problem).toBeUndefined();
      expect(
        agents.opens.slice(opened).find((each) => each.key === place.key)?.descriptor.place,
      ).toBe("Apartment › Copy of Oak prices");
    }),
);

it.effect(
  "refuses a fork of an agent Projects no longer has, or of a chat that goes, in its own words",
  () =>
    Effect.gen(function* () {
      const { agents, chat: newChat, project, quark } = yield* setup();
      expect(
        yield* Effect.flip(
          quark.call(Forks.fork, { from: "nobody", name: "Claude", summary: false }),
        ),
      ).toMatchObject({ _tag: "AGENT_NOT_FOUND" });
      const { chat } = yield* newChat(project.id);
      const going = yield* agents.holdDelete(chat.key);
      const deleting = yield* Effect.forkChild(
        quark.call(projectsService.deleteChat, { chat: chat.id }),
      );
      yield* Deferred.await(going.reached);
      expect(
        yield* Effect.flip(
          quark.call(Forks.fork, { from: chat.key, name: "Claude", summary: false }),
        ),
      ).toMatchObject({ _tag: "CHAT_DELETING" });
      yield* Deferred.succeed(going.release, undefined);
      yield* Fiber.join(deleting);
      expect(agents.deleted).toEqual([chat.key]);
    }),
);
