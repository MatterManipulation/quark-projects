// The person's sections through the window's service: what each call takes,
// what the window reads after it, and its refusals; the store's own rules
// are store-projects.test.ts's.
import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { ProjectPlaceGone, SectionGone, SectionNameTaken } from "../src/errors.js";
import { projectsService, projectTools } from "../src/service.js";
import { setup } from "./harness.js";

/** Apartment, Garden and Shed, made in that order by the window. */
const three = Effect.gen(function* () {
  const running = yield* setup();
  const make = (name: string, section?: string) =>
    running.quark.call(projectsService.createProject, {
      name,
      mainName: name,
      folder: running.quark.dataDir,
      engine: "claude",
      instructions: "",
      ...(section ? { section } : {}),
    });
  const garden = yield* make("Garden");
  const shed = yield* make("Shed", "Outdoors");
  return { ...running, apartment: running.project.id, garden: garden.id, shed: shed.id };
});
/** Each group as the window shows it: no section first, then each section's, by name. */
const groups = (store: {
  readonly projects: readonly {
    readonly id: string;
    readonly section: string | null;
    readonly position: number;
  }[];
  readonly sections: readonly { readonly id: string; readonly name: string }[];
}) =>
  [{ id: null, name: "" }, ...store.sections].map(({ id, name }) => [
    name,
    store.projects
      .filter((each) => each.section === id)
      .sort((a, b) => a.position - b.position)
      .map((each) => each.id),
  ]);

it.effect("makes a project in the section the person names, made if there is none", () =>
  Effect.gen(function* () {
    const { apartment, shed, store } = yield* three;
    expect(groups(yield* store)).toEqual([
      ["", [apartment, expect.any(String)]],
      ["Outdoors", [shed]],
    ]);
  }),
);

it.effect(
  "moves a project into a section by name, before another of that group or to its end, and out of any",
  () =>
    Effect.gen(function* () {
      const { apartment, garden, quark, shed, store } = yield* three;
      const move = (id: string, section: string | null, before: string | null) =>
        quark.call(projectsService.moveProject, { project: id, section, before });
      yield* move(garden, "outdoors", shed);
      expect(groups(yield* store)).toEqual([
        ["", [apartment]],
        ["Outdoors", [garden, shed]],
      ]);
      yield* move(apartment, "Indoors", null);
      expect(groups(yield* store)).toEqual([
        ["", []],
        ["Outdoors", [garden, shed]],
        ["Indoors", [apartment]],
      ]);
      yield* move(apartment, null, null);
      expect(groups(yield* store)).toEqual([
        ["", [apartment]],
        ["Outdoors", [garden, shed]],
      ]);
    }),
);

it.effect(
  "refuses, changing nothing, a move before a project of another group, or of a project gone",
  () =>
    Effect.gen(function* () {
      const { garden, quark, shed, store } = yield* three;
      const before = yield* store;
      // Into a section of a new name, before a project of another: refused,
      // and the section it would have made isn't there either.
      expect(
        yield* Effect.flip(
          quark.call(projectsService.moveProject, {
            project: garden,
            section: "Home",
            before: shed,
          }),
        ),
      ).toMatchObject({ _tag: "PROJECT_PLACE_GONE" });
      expect(yield* store).toEqual(before);
      expect(
        yield* Effect.flip(
          quark.call(projectsService.moveProject, { project: garden, section: null, before: shed }),
        ),
      ).toMatchObject({
        _tag: "PROJECT_PLACE_GONE",
        message: "That place in the list has changed.",
        guidance: "Look at the sidebar and move it again.",
      });
      expect(
        yield* Effect.flip(
          quark.call(projectsService.moveProject, {
            project: "gone",
            section: "Work",
            before: null,
          }),
        ),
      ).toMatchObject({ _tag: "PROJECT_NOT_FOUND", id: "gone" });
      expect(yield* store).toEqual(before);
    }),
);

it.effect("renames a section, refusing another's name, never merging them", () =>
  Effect.gen(function* () {
    const { garden, quark, store } = yield* three;
    yield* quark.call(projectsService.moveProject, {
      project: garden,
      section: "Indoors",
      before: null,
    });
    const [outdoors, indoors] = (yield* store).sections;
    if (!outdoors || !indoors) throw new Error("No sections");
    yield* quark.call(projectsService.renameSection, { section: outdoors.id, name: "Garden" });
    expect((yield* store).sections).toEqual([
      { id: outdoors.id, name: "Garden" },
      { id: indoors.id, name: "Indoors" },
    ]);
    expect(
      yield* Effect.flip(
        quark.call(projectsService.renameSection, { section: indoors.id, name: "garden" }),
      ),
    ).toMatchObject({
      _tag: "SECTION_NAME_TAKEN",
      taken: "Garden",
      message: "There is a section named Garden already.",
      guidance: "Choose another name.",
    });
    expect(
      yield* Effect.flip(
        quark.call(projectsService.renameSection, { section: "gone", name: "Lost" }),
      ),
    ).toMatchObject({ _tag: "SECTION_GONE", message: "That section is gone." });
    expect((yield* store).sections.map((each) => each.name)).toEqual(["Garden", "Indoors"]);
  }),
);

it.effect("moves a section past its neighbour, and refuses one that is gone", () =>
  Effect.gen(function* () {
    const { garden, quark, store } = yield* three;
    yield* quark.call(projectsService.moveProject, {
      project: garden,
      section: "Indoors",
      before: null,
    });
    const indoors = (yield* store).sections.find((each) => each.name === "Indoors");
    if (!indoors) throw new Error("No Indoors");
    yield* quark.call(projectsService.moveSection, { section: indoors.id, direction: "up" });
    expect((yield* store).sections.map((each) => each.name)).toEqual(["Indoors", "Outdoors"]);
    yield* quark.call(projectsService.moveSection, { section: indoors.id, direction: "down" });
    expect((yield* store).sections.map((each) => each.name)).toEqual(["Outdoors", "Indoors"]);
    expect(
      yield* Effect.flip(
        quark.call(projectsService.moveSection, { section: "gone", direction: "up" }),
      ),
    ).toMatchObject({ _tag: "SECTION_GONE" });
  }),
);

it.effect(
  "names a project's section to the agents that edit it, and to no one in what they find",
  () =>
    Effect.gen(function* () {
      const { asMain, quark, shed } = yield* three;
      expect(yield* quark.agent.call(projectTools.editProject, { project: shed })).toMatchObject({
        section: "Outdoors",
      });
      const listed = yield* asMain.call(projectTools.find, {});
      expect(JSON.stringify(listed)).not.toContain("Outdoors");
      const conversations = yield* quark.agent.call(projectTools.find, { project: shed });
      expect(JSON.stringify(conversations)).not.toContain("Outdoors");
    }),
);

it("publishes only each section call's own failures to the window", () => {
  const { moveProject, renameSection, moveSection } = projectsService;
  expect(Schema.is(moveProject.errors)(new ProjectPlaceGone())).toBe(true);
  expect(Schema.is(moveProject.errors)(new SectionNameTaken({ taken: "Work" }))).toBe(false);
  expect(Schema.is(renameSection.errors)(new SectionNameTaken({ taken: "Work" }))).toBe(true);
  expect(Schema.is(renameSection.errors)(new ProjectPlaceGone())).toBe(false);
  expect(Schema.is(moveSection.errors)(new SectionGone())).toBe(true);
  expect(Schema.is(moveSection.errors)(new SectionNameTaken({ taken: "Work" }))).toBe(false);
});
