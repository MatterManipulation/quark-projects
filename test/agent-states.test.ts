// What an agent reads of how conversations stand: which work, and which need
// the person and why.
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { AUTOMATIC_TURNS } from "../src/model.js";
import { projectTools } from "../src/service.js";
import { setup } from "./harness.js";

it.effect("lists beside each project its conversations that work or need the person, and why", () =>
  Effect.gen(function* () {
    const { agents, chat: newChat, project, quark, seen } = yield* setup();
    const { chat: failed } = yield* newChat(project.id, "Draft");
    const { chat: busy } = yield* newChat(project.id, "Quotes");
    const list = quark.agent.call(projectTools.find, {});
    expect(yield* list).toEqual({ projects: [{ id: project.id, name: "Apartment" }] });
    yield* agents.personWrites(failed.key, "Write it.");
    yield* agents.finish(failed.key, "failed");
    yield* agents.personWrites(busy.key, "Compare them.");
    yield* seen(failed.key, (agent) => agent?.status?.ended?.outcome === "failed");
    yield* seen(busy.key, (agent) => agent?.status?.settled === false);
    const states = [
      {
        chat: failed.id,
        title: "Draft",
        state: expect.stringMatching(/^needs the person: failed/),
      },
      { chat: busy.id, title: "Quotes", state: "working" },
    ];
    expect(yield* list).toEqual({ projects: [{ id: project.id, name: "Apartment", states }] });
    const { conversations } = (yield* quark.agent.call(projectTools.find, {
      project: project.id,
    })) as { conversations: unknown[] };
    expect(conversations).toHaveLength(3);
    expect(conversations).toEqual(
      expect.arrayContaining([{ project: project.id, title: "Reader" }, ...states]),
    );
    for (const { chat, state } of states)
      expect(yield* quark.agent.call(projectTools.read, { conversation: { chat } })).toMatchObject({
        state,
      });
    expect(
      yield* quark.agent.call(projectTools.read, { conversation: { project: project.id } }),
    ).toEqual({ lines: [] });
  }),
);

it.effect("says a message waits for the person's Continue, as it is sent and as it is read", () =>
  Effect.gen(function* () {
    const { asMain, chat: newChat, project, quark } = yield* setup();
    const { chat } = yield* newChat(project.id, "Fence");
    const write = asMain.call(projectTools.message, { to: { chat: chat.id }, text: "Go on." });
    for (let n = 0; n < AUTOMATIC_TURNS; n++) expect(yield* write).not.toHaveProperty("state");
    const state = expect.stringMatching(/^needs the person: paused/);
    expect(yield* write).toMatchObject({ held: true, state });
    expect(
      yield* quark.agent.call(projectTools.read, { conversation: { chat: chat.id } }),
    ).toMatchObject({ state });
  }),
);
