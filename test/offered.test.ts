// What Projects offers Matter for the person to find: its palette index, as
// the scripted palette takes each, and projects as gluons, found and
// described by its gluon handlers. That Matter's host takes them is
// quark.test.ts's.
import { expect, it } from "@effect/vitest";
import { Palette } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { ProjectGluon } from "../src/gluons.js";
import { projectsService } from "../src/service.js";
import { views } from "../ui/views.js";
import { setup } from "./harness.js";
import { working } from "./scripted-agents.js";

type Index = Parameters<(typeof Palette.Service)["publish"]>;
const idsOf = ([entries]: Index) => entries.map((entry) => entry.id);

/** Apartment and Garden, made in that order, in no section. */
const two = Effect.gen(function* () {
  const running = yield* setup();
  const garden = yield* running.quark.call(projectsService.createProject, {
    name: "Garden",
    mainName: "Gardener",
    folder: running.quark.dataDir,
    engine: "claude",
    instructions: "",
  });
  return { ...running, garden };
});

it.effect("gives Matter's palette its index as it starts, with the window's full search", () =>
  Effect.gen(function* () {
    const { agents, project } = yield* setup();
    const [first] = yield* agents.published((all) => all.length > 0);
    expect(first?.[1]).toEqual({ search: Palette.search(views.projects, "find") });
    const [last] = (yield* agents.published((all) =>
      all.some((index) => idsOf(index).includes(`project:${project.id}`)),
    )).slice(-1);
    expect(last?.[0]).toContainEqual(
      expect.objectContaining({
        id: `project:${project.id}`,
        title: "Apartment",
        kind: "Project",
        target: Palette.open(views.projects, { project: project.id }),
      }),
    );
  }),
);

it.effect("lists projects of one group in the person's order, then each one's rail", () =>
  Effect.gen(function* () {
    const { agents, garden, project, quark } = yield* two;
    const shed = yield* quark.call(projectsService.createProject, {
      name: "Shed",
      mainName: "Keeper",
      folder: quark.dataDir,
      engine: "claude",
      instructions: "",
    });
    const chat = yield* quark.call(projectsService.startChat, { project: project.id });
    // Shed before Garden: neither the order they were made in nor its reverse.
    yield* quark.call(projectsService.moveProject, {
      project: shed.id,
      section: null,
      before: garden.id,
    });
    const order = [
      `project:${project.id}`,
      `project:${shed.id}`,
      `project:${garden.id}`,
      `chat:${chat.id}`,
    ];
    const all = yield* agents.published((each) =>
      each.some((index) => JSON.stringify(idsOf(index)) === JSON.stringify(order)),
    );
    expect(idsOf(all.at(-1) ?? [[]])).toEqual(order);
  }),
);

it.effect(
  "finds projects as gluons by the start of a word of their name, newest first, a page at a time",
  () =>
    Effect.gen(function* () {
      const { garden, project, quark } = yield* two;
      const find = (query: string, limit = 10) => quark.call(ProjectGluon.find, { query, limit });
      expect(yield* find("")).toEqual({
        items: [
          { id: garden.id, title: "Garden" },
          { id: project.id, title: "Apartment" },
        ],
        more: false,
      });
      expect(yield* find("", 1)).toEqual({
        items: [{ id: garden.id, title: "Garden" }],
        more: true,
      });
      expect((yield* find("apart")).items).toEqual([{ id: project.id, title: "Apartment" }]);
      expect((yield* find("part")).items).toEqual([]);
    }),
);

it.effect("describes a project by its own conversation agents and reports when it is gone", () =>
  Effect.gen(function* () {
    const { agents, garden, main, project, quark, seen } = yield* two;
    const describe = (id: string) => quark.call(ProjectGluon.describe, { id });
    const gardener = (yield* quark.read(projectsService.state)).conversations.find(
      (each) => each.id === garden.conversation,
    );
    if (!gardener) throw new Error("No Gardener");
    yield* agents.news(gardener.key, { state: working });
    yield* seen(gardener.key, (agent) => agent?.status?.settled === false);
    expect(yield* describe(project.id)).toEqual({ title: "Apartment", needsYou: false });
    expect(yield* describe(garden.id)).toMatchObject({ status: "Gardener: Working" });
    yield* agents.news(main.key, { state: working });
    yield* seen(main.key, (agent) => agent?.status?.settled === false);
    expect(yield* describe(project.id)).toMatchObject({ status: "Reader: Working" });
    yield* quark.call(projectsService.deleteProject, { project: project.id });
    expect(yield* describe(project.id)).toEqual({ gone: true });
  }),
);
