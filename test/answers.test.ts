// What a caller can rely on at the moment a call answers, and at the edges of
// what it may send.
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import { ProjectGluon } from "../src/gluons.js";
import { MESSAGE_CHARS } from "../src/model.js";
import { projectsService, projectTools } from "../src/service.js";
import { setup } from "./harness.js";
import { idle, turnEnd } from "./scripted-agents.js";

it.effect("answers an open once its chat journal has been indexed", () =>
  Effect.gen(function* () {
    const { agents, project, quark, chat: newChat } = yield* setup();
    const { chat } = yield* newChat(project.id);
    yield* quark.stop;
    yield* agents.news(chat.key, {
      state: idle,
      entries: turnEnd("late", "completed", "Walnut is dearer.", 30),
    });
    yield* quark.restart;
    yield* quark.call(projectsService.openConversation, { conversation: chat.id });
    const { found } = yield* quark.call(projectsService.search, { query: "walnut" });
    expect(found.map((each) => each.chat)).toEqual([chat.id]);
  }),
);

it.effect("says a project isn't there before what is wrong with the words for it", () =>
  Effect.gen(function* () {
    const { quark } = yield* setup();
    expect(
      yield* Effect.flip(
        quark.agent.call(projectTools.message, {
          to: { project: "nowhere" },
          text: "x".repeat(MESSAGE_CHARS),
        }),
      ),
    ).toMatchObject({ _tag: "PROJECT_NOT_FOUND" });
  }),
);

it.effect("finds no project for a query with no word in it, and every project for none", () =>
  Effect.gen(function* () {
    const { project, quark } = yield* setup();
    const find = (query?: string) =>
      Effect.map(
        quark.call(ProjectGluon.find, { ...(query === undefined ? {} : { query }), limit: 10 }),
        ({ items }) => items.map((each) => each.id),
      );
    expect(yield* find("!!!")).toEqual([]);
    expect(yield* find()).toEqual([project.id]);
    expect(yield* find("apart")).toEqual([project.id]);
  }),
);
