// What the store keeps of a project for the person: its gluons, the
// sections they group projects in, the order they keep them in, and edits.
import { expect, it } from "@effect/vitest";
import type { GluonRef } from "@matter/sdk";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import type { Store as Stored } from "../src/model.js";
import { anotherProject, made, main, type Opened, setup } from "./stores.js";

/** What the person's order reads of a store. */
type Read = {
  readonly projects: readonly Pick<Stored["projects"][number], "id" | "section" | "position">[];
  readonly sections: readonly Stored["sections"][number][];
};

const gluon = (id: string, title = id) => ({
  quark: { id: "code", installation: "i-code", title: "Code" },
  kind: "session",
  id,
  title,
});

/** The project's gluons as `list`, whatever it holds. */
const keep = (store: Opened, list: readonly GluonRef[], project = "p1") =>
  store.changeGluons(project, () => Result.succeed(list));

it.effect("keeps a project's gluons in the person's order, each once", () =>
  Effect.gen(function* () {
    const { store, raw, replica, committed } = yield* setup;
    expect(yield* keep(store, [gluon("b"), gluon("a")])).toBe(true);
    expect((yield* replica).projects[0]?.gluons).toEqual([gluon("b"), gluon("a")]);
    expect(yield* committed).toEqual(yield* replica);
    // The same list again changes nothing.
    expect(yield* keep(store, [gluon("b"), gluon("a")])).toBe(false);
    for (const gluons of [
      [gluon("a"), gluon("a", "Again")],
      Array.from({ length: 51 }, (_, n) => gluon(`g${n}`)),
    ])
      expect(yield* Effect.flip(keep(store, gluons))).toMatchObject({
        _tag: "GLUONS_INVALID",
      });
    expect(yield* Effect.flip(keep(store, [], "p9"))).toMatchObject({
      _tag: "PROJECT_NOT_FOUND",
      id: "p9",
    });
    // SQL keeps the list a list, as the schema does.
    expect(() => raw.prepare("UPDATE projects SET gluons='{}' WHERE id='p1'").run()).toThrow(
      "CHECK",
    );
    expect((yield* replica).projects[0]?.gluons).toEqual([gluon("b"), gluon("a")]);
  }),
);

it.effect("changes a project's gluons from the list it holds as the change is saved", () =>
  Effect.gen(function* () {
    const { store, replica } = yield* setup;
    yield* keep(store, [gluon("a")]);
    // Another window's change was saved first: this one is made of what it left.
    yield* store.changeGluons("p1", (held) => Result.succeed([...held, gluon("b")]));
    const seen: (readonly GluonRef[])[] = [];
    yield* store.changeGluons("p1", (held) => {
      seen.push(held);
      return Result.succeed(held.filter((each) => each.id !== "a"));
    });
    expect(seen).toEqual([[gluon("a"), gluon("b")]]);
    expect((yield* replica).projects[0]?.gluons).toEqual([gluon("b")]);
    // An edit's refusal saves nothing.
    expect(
      yield* Effect.flip(store.changeGluons("p1", () => Result.fail("refused" as const))),
    ).toBe("refused");
    expect((yield* replica).projects[0]?.gluons).toEqual([gluon("b")]);
  }),
);

it.effect("saves and shows nothing of a refused change, though it began writing", () =>
  Effect.gen(function* () {
    const { store, replica, committed } = yield* setup;
    const before = yield* replica;
    // Into a new section, before a project that isn't there: the section is
    // written, then the place refused.
    expect(
      yield* Effect.flip(store.moveProject("p1", { id: "s9", name: "Later" }, "gone")),
    ).toMatchObject({ _tag: "PROJECT_PLACE_GONE" });
    expect(yield* committed).toEqual(before);
    expect(yield* replica).toEqual(before);
  }),
);

/** The sections as kept, in the person's order, each with the projects in it. */
const sectionsOf = (store: Read) =>
  store.sections.map(({ id, name }) => ({
    id,
    name,
    projects: store.projects.filter((each) => each.section === id).map((each) => each.id),
  }));
/** Each group's projects as the person sees them: those with no section, then each section. */
const groupsOf = (store: Read) => {
  const inGroup = (section: string | null) =>
    store.projects
      .filter((each) => each.section === section)
      .sort((a, b) => a.position - b.position)
      .map((each) => each.id);
  return [inGroup(null), ...store.sections.map((each) => inGroup(each.id))];
};

it.effect(
  "keeps a project in one section at most, a new section last, the same name in any case reaching the same one, and publishes each change",
  () =>
    Effect.gen(function* () {
      const { store, replica, committed } = yield* setup;
      yield* anotherProject(store, "p2");
      expect((yield* committed).sections).toEqual([]);
      expect((yield* store.project("p1")).section).toBeNull();

      yield* store.moveProject("p1", { id: "s1", name: "Work" }, null);
      yield* store.moveProject("p2", { id: "s2", name: "Home" }, null);
      expect(sectionsOf(yield* committed)).toEqual([
        { id: "s1", name: "Work", projects: ["p1"] },
        { id: "s2", name: "Home", projects: ["p2"] },
      ]);
      expect(sectionsOf(yield* replica)).toEqual(sectionsOf(yield* committed));

      // Typed in another case it is the same section, under the name it has.
      yield* store.moveProject("p2", { id: "s3", name: "wORK" }, null);
      expect(sectionsOf(yield* committed)).toEqual([
        { id: "s1", name: "Work", projects: ["p1", "p2"] },
      ]);
      expect(sectionsOf(yield* replica)).toEqual(sectionsOf(yield* committed));
      expect(
        yield* Effect.flip(store.moveProject("gone", { id: "s4", name: "Lost" }, null)),
      ).toMatchObject({
        _tag: "PROJECT_NOT_FOUND",
        id: "gone",
        message: "That project isn't there any more.",
      });
      expect((yield* committed).sections.map((each) => each.name)).toEqual(["Work"]);
    }),
);

it.effect(
  "has no empty section: one goes as its last project leaves or is deleted, and one that holds a project can't be deleted",
  () =>
    Effect.gen(function* () {
      const { store, raw, replica, committed } = yield* setup;
      yield* anotherProject(store, "p2");
      yield* store.moveProject("p1", { id: "s1", name: "Work" }, null);
      yield* store.moveProject("p2", { id: "s1b", name: "Work" }, null);

      yield* store.moveProject("p1", null, null);
      expect(sectionsOf(yield* committed)).toEqual([{ id: "s1", name: "Work", projects: ["p2"] }]);
      expect(() => raw.exec("DELETE FROM sections")).toThrow(/FOREIGN KEY/);
      // Each its own place, none before the first.
      const placed = (position: number) =>
        `INSERT INTO sections(id,name,position) VALUES('s9','Other',${position})`;
      const taken = raw.prepare("SELECT position FROM sections WHERE id='s1'").pluck().get();
      expect(() => raw.exec(placed(taken as number))).toThrow(/UNIQUE/);
      expect(() => raw.exec(placed(-1))).toThrow(/CHECK/);

      // Into another: the one it left goes, as nothing holds it.
      yield* store.moveProject("p2", { id: "s2", name: "Home" }, null);
      expect(sectionsOf(yield* committed)).toEqual([{ id: "s2", name: "Home", projects: ["p2"] }]);
      expect(sectionsOf(yield* replica)).toEqual(sectionsOf(yield* committed));

      // Its last project deleted.
      yield* store.deleteProject("p2");
      expect((yield* committed).sections).toEqual([]);
      expect((yield* replica).sections).toEqual([]);
    }),
);

it.effect("makes a project in a section as one step: one it can't make leaves no section", () =>
  Effect.gen(function* () {
    const { store, replica, committed } = yield* setup;
    const garden = { ...made, id: "p2", name: "Garden" };
    const gardener = { ...main, id: "c2", key: "m2" };
    yield* store.createProject(garden, gardener, 1, { id: "s1", name: "Outdoors" });
    expect(sectionsOf(yield* committed)).toEqual([
      { id: "s1", name: "Outdoors", projects: ["p2"] },
    ]);
    expect(sectionsOf(yield* replica)).toEqual(sectionsOf(yield* committed));

    // Its main agent's key is taken: nothing of it stays.
    expect(
      yield* Effect.flip(
        store.createProject({ ...garden, id: "p3" }, { ...gardener, id: "c3" }, 1, {
          id: "s2",
          name: "Indoors",
        }),
      ),
    ).toMatchObject({ _tag: "PROJECTS_WRITE_FAILED" });
    expect((yield* committed).sections.map((each) => each.name)).toEqual(["Outdoors"]);
    expect((yield* committed).projects.map((each) => each.id)).toEqual(["p1", "p2"]);
  }),
);

it.effect(
  "renames a section, its own name in another case too, and refuses another's, never merging them",
  () =>
    Effect.gen(function* () {
      const { store, replica, committed } = yield* setup;
      yield* anotherProject(store, "p2");
      yield* store.moveProject("p1", { id: "s1", name: "Work" }, null);
      yield* store.moveProject("p2", { id: "s2", name: "Home" }, null);

      yield* store.renameSection("s1", "Office");
      yield* store.renameSection("s1", "OFFICE");
      expect((yield* replica).sections).toEqual([
        { id: "s1", name: "OFFICE" },
        { id: "s2", name: "Home" },
      ]);
      expect(yield* Effect.flip(store.renameSection("s2", "office"))).toMatchObject({
        _tag: "SECTION_NAME_TAKEN",
        taken: "OFFICE",
        message: "There is a section named OFFICE already.",
      });
      expect(sectionsOf(yield* committed)).toEqual([
        { id: "s1", name: "OFFICE", projects: ["p1"] },
        { id: "s2", name: "Home", projects: ["p2"] },
      ]);
      expect(yield* Effect.flip(store.renameSection("gone", "Lost"))).toMatchObject({
        _tag: "SECTION_GONE",
      });
    }),
);

it.effect(
  "moves a section up and down past its neighbour, even over the gap one that went leaves; at the end it stays",
  () =>
    Effect.gen(function* () {
      const { store, replica, committed } = yield* setup;
      yield* anotherProject(store, "p2");
      yield* anotherProject(store, "p3");
      yield* store.moveProject("p1", { id: "s1", name: "One" }, null);
      yield* store.moveProject("p2", { id: "s2", name: "Two" }, null);
      yield* store.moveProject("p3", { id: "s3", name: "Three" }, null);
      const order = Effect.map(committed, ({ sections }) => sections.map((each) => each.name));

      yield* store.moveSection("s3", "up");
      expect(yield* order).toEqual(["One", "Three", "Two"]);
      expect((yield* replica).sections.map((each) => each.name)).toEqual(yield* order);
      yield* store.moveSection("s1", "down");
      expect(yield* order).toEqual(["Three", "One", "Two"]);
      yield* store.moveSection("s3", "up");
      yield* store.moveSection("s2", "down");
      expect(yield* order).toEqual(["Three", "One", "Two"]);

      // The middle one goes: its neighbours are next to each other now.
      yield* store.deleteProject("p1");
      yield* store.moveSection("s2", "up");
      expect(yield* order).toEqual(["Two", "Three"]);

      // A section made now goes after those there are.
      yield* store.moveProject("p2", { id: "s4", name: "Four" }, null);
      yield* store.moveProject("p2", { id: "s5", name: "Two again" }, null);
      expect(yield* order).toEqual(["Three", "Two again"]);
      expect(yield* Effect.flip(store.moveSection("gone", "up"))).toMatchObject({
        _tag: "SECTION_GONE",
      });
    }),
);

it.effect(
  "keeps projects in the person's order: a new one last, moved before another of its group or to its end, its position unique",
  () =>
    Effect.gen(function* () {
      const { store, raw, replica, committed } = yield* setup;
      for (const id of ["p2", "p3", "p4"]) yield* anotherProject(store, id);
      expect(groupsOf(yield* committed)).toEqual([["p1", "p2", "p3", "p4"]]);

      yield* store.moveProject("p4", null, "p2");
      expect(groupsOf(yield* committed)).toEqual([["p1", "p4", "p2", "p3"]]);
      expect(groupsOf(yield* replica)).toEqual(groupsOf(yield* committed));
      yield* store.moveProject("p1", null, null);
      expect(groupsOf(yield* committed)).toEqual([["p4", "p2", "p3", "p1"]]);
      expect(groupsOf(yield* replica)).toEqual(groupsOf(yield* committed));
      // A new one goes last, whatever moved.
      yield* anotherProject(store, "p5");
      expect(groupsOf(yield* committed)).toEqual([["p4", "p2", "p3", "p1", "p5"]]);
      // Before the first, again and again, each step keeps every position its own.
      yield* store.moveProject("p5", null, "p4");
      yield* store.moveProject("p3", null, "p5");
      expect(groupsOf(yield* committed)).toEqual([["p3", "p5", "p4", "p2", "p1"]]);
      const positions = (yield* committed).projects.map((each) => each.position);
      expect(new Set(positions).size).toBe(positions.length);
      expect(() => raw.exec("UPDATE projects SET position=0")).toThrow(/UNIQUE/);
      expect(() => raw.exec("UPDATE projects SET position=-1 WHERE id='p1'")).toThrow(/CHECK/);
      expect(() =>
        raw.exec("INSERT INTO projects(id,name,folder,instructions,at) VALUES('p9','N','/w','',0)"),
      ).toThrow(/NOT NULL/);
    }),
);

it.effect("moves a project into another group and places it there as one step", () =>
  Effect.gen(function* () {
    const { store, replica, committed } = yield* setup;
    for (const id of ["p2", "p3", "p4"]) yield* anotherProject(store, id);
    yield* store.moveProject("p2", { id: "s1", name: "Work" }, null);
    yield* store.moveProject("p3", { id: "s2", name: "Work" }, null);
    expect(groupsOf(yield* committed)).toEqual([
      ["p1", "p4"],
      ["p2", "p3"],
    ]);
    // Before one of the group it joins.
    yield* store.moveProject("p4", { id: "s3", name: "work" }, "p3");
    expect(groupsOf(yield* committed)).toEqual([["p1"], ["p2", "p4", "p3"]]);
    expect(groupsOf(yield* replica)).toEqual(groupsOf(yield* committed));
    // Out of a section, before one with none.
    yield* store.moveProject("p3", null, "p1");
    expect(groupsOf(yield* committed)).toEqual([
      ["p3", "p1"],
      ["p2", "p4"],
    ]);
    // Into a new one, at its end: the one it left goes, if it was the last there.
    yield* store.moveProject("p2", { id: "s4", name: "Home" }, null);
    yield* store.moveProject("p4", { id: "s4b", name: "Home" }, "p2");
    expect((yield* committed).sections).toEqual([{ id: "s4", name: "Home" }]);
    expect(groupsOf(yield* committed)).toEqual([
      ["p3", "p1"],
      ["p4", "p2"],
    ]);
  }),
);

it.effect(
  "refuses, changing nothing, to place a project before one that isn't in the group it lands in",
  () =>
    Effect.gen(function* () {
      const { store, replica, committed } = yield* setup;
      for (const id of ["p2", "p3"]) yield* anotherProject(store, id);
      yield* store.moveProject("p2", { id: "s1", name: "Work" }, null);
      const before = yield* committed;
      // In another group; a section it would have made goes with the refusal. Gone, and itself.
      for (const [project, section, at] of [
        ["p3", { id: "s2", name: "Home" }, "p1"],
        ["p1", null, "p2"],
        ["p3", null, "gone"],
        ["p3", null, "p3"],
      ] as const)
        expect(yield* Effect.flip(store.moveProject(project, section, at))).toMatchObject({
          _tag: "PROJECT_PLACE_GONE",
        });
      expect(yield* committed).toEqual(before);
      expect(yield* replica).toEqual(before);
    }),
);

it.effect(
  "keeps what a project's creation orders apart from the person's order: the store and what agents find stay oldest first",
  () =>
    Effect.gen(function* () {
      const { store, replica, committed } = yield* setup;
      for (const id of ["p2", "p3"]) yield* anotherProject(store, id);
      yield* store.moveProject("p3", null, "p1");
      yield* store.moveProject("p2", { id: "s1", name: "Work" }, null);
      expect((yield* committed).projects.map((each) => each.id)).toEqual(["p1", "p2", "p3"]);
      expect((yield* replica).projects.map((each) => each.id)).toEqual(["p1", "p2", "p3"]);
      expect(yield* store.findProjects(0)).toEqual({
        projects: [
          { id: "p1", name: "Apartment" },
          { id: "p2", name: "p2" },
          { id: "p3", name: "p3" },
        ],
      });
    }),
);

it.effect("lists projects for agents fifty a page, saying where the next starts", () =>
  Effect.gen(function* () {
    const { store } = yield* setup;
    for (let n = 2; n <= 51; n++) yield* anotherProject(store, `p${n}`);
    const first = yield* store.findProjects(0);
    expect(first.projects).toHaveLength(50);
    expect(first.next).toBe(50);
    expect(yield* store.findProjects(50)).toEqual({ projects: [{ id: "p51", name: "p51" }] });
  }),
);

it.effect(
  "edits a project as one step: its name, its main agent's and its section, all found anew and published",
  () =>
    Effect.gen(function* () {
      const { store, replica } = yield* setup;
      yield* anotherProject(store, "p2");
      yield* store.editProject("p1", {
        name: "Flat",
        mainName: "Mira",
        section: { id: "s1", name: "Work" },
      });
      expect((yield* replica).projects[0]).toMatchObject({ name: "Flat", section: "s1" });
      expect((yield* replica).conversations.find((each) => each.id === "c1")).toMatchObject({
        key: "mp1",
        name: "Mira",
      });
      expect((yield* replica).sections).toEqual([{ id: "s1", name: "Work" }]);
      expect(yield* store.project("p1")).toEqual(
        (yield* replica).projects.find((each) => each.id === "p1"),
      );
      expect((yield* store.search("flat")).found.map((each) => each.project)).toEqual(["p1"]);
      expect((yield* store.search("apartment")).found).toEqual([]);
      expect(yield* Effect.flip(store.editProject("gone", { name: "Flat" }))).toMatchObject({
        _tag: "PROJECT_NOT_FOUND",
        id: "gone",
      });
    }),
);

it.effect("keeps what an edit leaves out, and says which instructions it replaced", () =>
  Effect.gen(function* () {
    const { store, replica } = yield* setup;
    yield* store.editProject("p1", {
      name: "Flat",
      mainName: "Mira",
      section: { id: "s1", name: "Work" },
    });
    const replaced = (edit: Parameters<typeof store.editProject>[1]) =>
      Effect.map(store.editProject("p1", edit), (answer) => answer.replaced);
    expect(yield* replaced({ instructions: "Metric units." })).toBe("Keep costs under 2000.");
    expect(yield* replaced({ name: "Loft" })).toBeUndefined();
    expect(yield* replaced({ instructions: "Metric units." })).toBeUndefined();
    expect(yield* replaced({ instructions: "Ask first." })).toBe("Metric units.");
    expect(yield* replaced({ instructions: "" })).toBe("Ask first.");
    expect(yield* store.project("p1")).toMatchObject({
      name: "Loft",
      section: "s1",
      instructions: "",
    });
    expect(yield* store.sectionOf("p1")).toBe("Work");
    expect((yield* replica).conversations.find((each) => each.id === "c1")?.name).toBe("Mira");
    yield* store.editProject("p1", { section: null });
    expect((yield* store.project("p1")).section).toBeNull();
    expect(yield* store.sectionOf("p1")).toBeNull();
    expect((yield* replica).sections).toEqual([]);
  }),
);

it.effect("leaves all as it was when any part of an edit is refused", () =>
  Effect.gen(function* () {
    const { store, replica, committed } = yield* setup;
    const before = yield* committed;
    expect(
      yield* Effect.flip(
        store.editProject("p1", {
          name: "Flat",
          mainName: "Two\nlines",
          instructions: "Metric units.",
          section: { id: "s1", name: "Work" },
        }),
      ),
    ).toMatchObject({ _tag: "PROJECTS_WRITE_FAILED" });
    expect(yield* committed).toEqual(before);
    expect(yield* replica).toEqual(before);
  }),
);

it.effect(
  "moves an edited project to its new section's end, and keeps its place when its section stays",
  () =>
    Effect.gen(function* () {
      const { store, committed } = yield* setup;
      for (const id of ["p2", "p3"]) yield* anotherProject(store, id);
      yield* store.moveProject("p1", { id: "s1", name: "Work" }, null);
      yield* store.moveProject("p2", { id: "s2", name: "Work" }, null);
      // The same section, its name in another case, and no section staying none.
      yield* store.editProject("p1", { section: { id: "s3", name: "wORK" } });
      yield* store.editProject("p3", { section: null });
      expect(groupsOf(yield* committed)).toEqual([["p3"], ["p1", "p2"]]);
      yield* store.editProject("p3", { section: { id: "s4", name: "Work" } });
      expect(groupsOf(yield* committed)).toEqual([[], ["p1", "p2", "p3"]]);
      // Out of it, the one it leaves staying while it holds another.
      yield* store.editProject("p1", { section: null });
      expect(groupsOf(yield* committed)).toEqual([["p1"], ["p2", "p3"]]);
      expect((yield* committed).sections.map((each) => each.name)).toEqual(["Work"]);
    }),
);
