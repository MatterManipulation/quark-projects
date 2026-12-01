// Generate name: what the person's Quick answers model names a chat, a
// project or a section from, over a recorded quick answer. Nothing is kept
// until the window keeps the name with the thing's own rename.
import { expect, it } from "@effect/vitest";
import { GenerateUnavailable } from "@matter/sdk";
import type { PersonOptions } from "@matter/testing";
import * as Effect from "effect/Effect";
import { projectsService } from "../src/service.js";
import { setup } from "./harness.js";
import { idle, turnEnd } from "./scripted-agents.js";

/** A model that answers `name`, and what it was asked. */
const answering = (name: string) => {
  const asked: { purpose: string; prompt: string }[] = [];
  const generate: NonNullable<PersonOptions["generate"]> = (request) =>
    Effect.sync(() => {
      asked.push(request);
      return { name };
    });
  return { asked, generate };
};

/** The person asked `text` in the conversation under `key`, and its agent answered `reply`. */
const talked = (key: string, text: string, reply: string) => ({
  key,
  change: {
    state: idle,
    entries: [
      {
        kind: "message" as const,
        id: "m-1",
        at: 1,
        from: { kind: "person" as const },
        text,
        delivery: { state: "accepted" as const, turn: "t-1" },
      },
      ...turnEnd("t-1", "completed", reply, 5),
    ],
  },
});

it.effect("a chat is named from what was asked in it and its latest answer", () =>
  Effect.gen(function* () {
    const model = answering("Kitchen tiles budget");
    const { agents, project, quark, chat: newChat } = yield* setup({ generate: model.generate });
    const { chat } = yield* newChat(project.id, "New chat");
    const said = talked(chat.key, "What would new kitchen tiles cost?", "About 900 for 12 m².");
    yield* agents.news(said.key, said.change);
    expect(yield* quark.call(projectsService.nameChat, { chat: chat.id })).toBe(
      "Kitchen tiles budget",
    );
    expect(model.asked[0]?.purpose).toBe("Name a chat");
    expect(model.asked[0]?.prompt).toContain("What would new kitchen tiles cost?");
    expect(model.asked[0]?.prompt).toContain("About 900 for 12 m².");
    // The window keeps it with renameChat: until then the chat keeps its name.
    const stored = (yield* quark.read(projectsService.state)).conversations.find(
      (each) => each.id === chat.id,
    );
    expect(stored?.name).toBe("New chat");
  }),
);

it.effect("a project is named from its folder, its instructions and its main conversation", () =>
  Effect.gen(function* () {
    const model = answering("Flat renovation");
    const { agents, project, main, quark } = yield* setup({ generate: model.generate });
    const said = talked(main.key, "Plan the bathroom first.", "Bathroom first, then the hall.");
    yield* agents.news(said.key, said.change);
    expect(yield* quark.call(projectsService.nameProject, { project: project.id })).toBe(
      "Flat renovation",
    );
    const [asked] = model.asked;
    expect(asked?.prompt).toContain("Keep costs under 2000.");
    expect(asked?.prompt).toContain("Plan the bathroom first.");
    expect(asked?.prompt).toContain(`Its folder: ${quark.dataDir.split(/[\\/]/).at(-1)}`);
  }),
);

it.effect("a section is named from the projects in it, and one gone is refused", () =>
  Effect.gen(function* () {
    const model = answering("Home");
    const { project, quark } = yield* setup({ generate: model.generate });
    yield* quark.call(projectsService.moveProject, {
      project: project.id,
      section: "Stuff",
      before: null,
    });
    const [section] = (yield* quark.read(projectsService.state)).sections;
    if (!section) throw new Error("no section");
    expect(yield* quark.call(projectsService.nameSection, { section: section.id })).toBe("Home");
    expect(model.asked[0]?.prompt).toContain("Apartment");
    const gone = yield* Effect.flip(quark.call(projectsService.nameSection, { section: "gone" }));
    expect(gone._tag).toBe("SECTION_GONE");
  }),
);

it.effect("when no model can answer, the failure is Matter's, in its words", () =>
  Effect.gen(function* () {
    const {
      project,
      quark,
      chat: newChat,
    } = yield* setup({
      generate: () => Effect.fail(new GenerateUnavailable({ reason: "signed-out" })),
    });
    const { chat } = yield* newChat(project.id, "New chat");
    const failure = yield* Effect.flip(quark.call(projectsService.nameChat, { chat: chat.id }));
    expect(failure._tag).toBe("GENERATE_UNAVAILABLE");
    expect(failure.message).toBe("No agent can give a quick answer right now.");
  }),
);
