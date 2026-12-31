import { expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { projectsService, projectTools } from "../src/service.js";
import { Store } from "../src/store.js";
import { projectToolLines } from "../src/tools.js";
import { setup as running } from "./harness.js";
import { made, main, setup } from "./stores.js";

const gluon = {
  quark: { id: "code", installation: "i-code", title: "Code" },
  kind: "session",
  id: "g1",
  title: "Fix login",
};

const prepared = Effect.gen(function* () {
  const { store, committed, raw } = yield* setup;
  yield* store.editProject("p1", {
    name: "Matter test",
    instructions: "First\nSecond\nThird",
    section: { id: "s1", name: "Backlog" },
  });
  yield* store.createProject(
    { ...made, id: "p2", name: "Other work" },
    { ...main, id: "c3", key: "mp2" },
    3,
    { id: "s2", name: "Testing" },
  );
  yield* store.createChat({ id: "c2", project: "p1", key: "chat2", engine: "claude" }, 2);
  yield* store.renameChat("c2", "Testing plan");
  yield* store.addItems("p1", [{ kind: "file", path: "/work/private/infra-bugs.md" }]);
  yield* store.addItems("p1", [
    {
      kind: "link",
      url: "https://example.com/private",
      title: "Infra guide",
    },
  ]);
  yield* store.changeGluons("p1", () => Result.succeed([gluon]));
  const before = yield* committed;
  const beforeState = yield* store.state.get;
  const beforeDatabase = raw.serialize();
  return {
    check: <E>(line: Effect.Effect<string | undefined, E, Store>, expected: string | undefined) =>
      Effect.gen(function* () {
        expect(yield* line.pipe(Effect.provideService(Store, store))).toBe(expected);
        expect(yield* committed).toEqual(before);
        expect(yield* store.state.get).toEqual(beforeState);
        expect(raw.serialize()).toEqual(beforeDatabase);
      }),
  };
});

it.effect("create_project names the new project and main agent without saving anything", () =>
  Effect.gen(function* () {
    const { check } = yield* prepared;
    yield* check(
      projectToolLines.createProject({
        name: "New work",
        mainName: "Theo",
        folder: "/work/private",
        engine: "claude",
      }),
      "Create New work with Theo as its main agent",
    );
    yield* check(
      projectToolLines.createProject({
        name: "New work",
        mainName: "New work",
        folder: "/work/private",
      }),
      "Create project New work",
    );
    // Both names are required decoded input: every valid creation has a line.
  }),
);

it.effect("start_chat and rename_chat name the chat and its project without saving anything", () =>
  Effect.gen(function* () {
    const { check } = yield* prepared;
    yield* check(
      projectToolLines.startChat({ project: "p1", title: "Release notes" }),
      "Start Release notes in Matter test",
    );
    yield* check(projectToolLines.startChat({ project: "missing", title: "Notes" }), undefined);
    yield* check(
      projectToolLines.renameChat({ chat: "c2", title: "Launch plan" }),
      "Rename Testing plan to Launch plan in Matter test",
    );
    yield* check(projectToolLines.renameChat({ chat: "c2", title: "Testing plan" }), undefined);
    yield* check(projectToolLines.renameChat({ chat: "missing", title: "Plan" }), undefined);
  }),
);

it.effect(
  "item names stored files and links, falls back on absent targets, and changes nothing",
  () =>
    Effect.gen(function* () {
      const { check } = yield* prepared;
      const line = projectToolLines.item;
      yield* check(
        line({ project: "p1", item: { kind: "file", path: "C:\\private\\notes.md" } }),
        "Add notes.md to Matter test",
      );
      yield* check(
        line({
          project: "p1",
          item: { kind: "file", path: "/work/private/infra-bugs.md" },
          remove: true,
        }),
        "Remove infra-bugs.md from Matter test",
      );
      yield* check(
        line({
          project: "p1",
          item: {
            kind: "link",
            url: "https://example.com/private",
            title: "Untrusted input title",
          },
          remove: true,
        }),
        "Remove Infra guide from Matter test",
      );
      yield* check(
        line({
          project: "p1",
          item: { kind: "link", url: "https://example.com/private", title: "Deployment guide" },
        }),
        "Rename Infra guide to Deployment guide in Matter test",
      );
      yield* check(
        line({
          project: "p1",
          item: { kind: "link", url: "https://user:password@example.org/a?token=secret#private" },
        }),
        "Add example.org to Matter test",
      );
      yield* check(
        line({ project: "missing", item: { kind: "file", path: "/absent" } }),
        undefined,
      );
      yield* check(
        line({ project: "p1", item: { kind: "file", path: "/absent" }, remove: true }),
        undefined,
      );
      yield* check(
        line({ project: "p1", item: { kind: "file", path: "/work/private/infra-bugs.md" } }),
        undefined,
      );
    }),
);

it.effect(
  "gluon uses the held title when removing, falls back on absent targets, and changes nothing",
  () =>
    Effect.gen(function* () {
      const { check } = yield* prepared;
      const line = projectToolLines.gluon;
      yield* check(
        line({ project: "p1", gluon: { ...gluon, id: "g2", title: "Review release" } }),
        "Add Review release to Matter test",
      );
      yield* check(
        line({ project: "p1", gluon: { ...gluon, title: "Different input" }, remove: true }),
        "Remove Fix login from Matter test",
      );
      yield* check(line({ project: "missing", gluon }), undefined);
      yield* check(line({ project: "p1", gluon }), undefined);
      yield* check(
        line({ project: "p1", gluon: { ...gluon, id: "missing" }, remove: true }),
        undefined,
      );
    }),
);

it.effect("edit_project says each actual edit by name and instruction counts without writing", () =>
  Effect.gen(function* () {
    const { check } = yield* prepared;
    const line = projectToolLines.editProject;
    yield* check(line({ project: "p1", section: "Testing" }), "Move Matter test to Testing");
    yield* check(line({ project: "p1", section: null }), "Move Matter test to No section");
    yield* check(line({ project: "p1", name: "Launch" }), "Rename Matter test to Launch");
    yield* check(
      line({ project: "p1", mainName: "Theo" }),
      "Rename Matter test's main agent to Theo",
    );
    yield* check(
      line({ project: "p1", instructions: "a\nb\nc\nd\ne" }),
      "Replace Matter test's instructions (3 lines, now 5)",
    );
    yield* check(
      line({ project: "p1", instructions: "" }),
      "Replace Matter test's instructions (3 lines, now 0)",
    );
    yield* check(
      line({
        project: "p1",
        name: "Launch",
        mainName: "Theo",
        section: "Testing",
        instructions: "a\nb",
      }),
      "Edit Matter test: name, main agent, section, instructions",
    );
    yield* check(
      line({
        project: "p1",
        name: "Matter test",
        mainName: "Reader",
        section: "backlog",
        instructions: "First\nSecond\nThird",
      }),
      undefined,
    );
    yield* check(
      line({ project: "p1", name: "Launch", instructions: "New rules", mainName: "Reader" }),
      "Edit Matter test: name, instructions",
    );
    yield* check(
      line({ project: "p1", instructions: "New rules", section: "Testing" }),
      "Edit Matter test: section, instructions",
    );
    yield* check(line({ project: "p1", section: "BACKLOG" }), undefined);
    yield* check(line({ project: "p1", section: "testing" }), "Move Matter test to Testing");
    yield* check(line({ project: "missing", section: "Testing" }), undefined);
  }),
);

it.effect(
  "message names its project or chat destination, never its words, and changes nothing",
  () =>
    Effect.gen(function* () {
      const { check } = yield* prepared;
      const line = projectToolLines.message;
      yield* check(
        line({ to: { project: "p1" }, text: "Private message\nwith more words" }),
        "Write to Matter test's main agent",
      );
      yield* check(
        line({ to: { chat: "c2" }, text: "Private message" }),
        "Write to Testing plan in Matter test",
      );
      yield* check(line({ to: { project: "missing" }, text: "Private" }), undefined);
      yield* check(line({ to: { chat: "missing" }, text: "Private" }), undefined);
    }),
);

it.effect("edit_project names the section SQLite will use when NOCASE meets a NUL", () =>
  Effect.gen(function* () {
    const { store, raw } = yield* setup;
    yield* store.editProject("p1", { name: "Matter test" });
    yield* store.createProject({ ...made, id: "p2" }, { ...main, id: "c2", key: "mp2" }, 2, {
      id: "s1",
      name: "A\u0000x",
    });
    const input = yield* Schema.decodeUnknownEffect(projectTools.editProject.input)({
      project: "p1",
      section: "A\u0000y",
    });
    const before = raw.serialize();
    const state = yield* store.state.get;
    expect(
      yield* projectToolLines.editProject(input).pipe(Effect.provideService(Store, store)),
    ).toBe("Move Matter test to A x");
    expect(raw.serialize()).toEqual(before);
    expect(yield* store.state.get).toEqual(state);
    if (typeof input.section !== "string") throw new Error("The fixture needs a section name");
    yield* store.editProject(input.project, { section: { id: "s2", name: input.section } });
    expect(yield* store.sectionOf(input.project)).toBe("A\u0000x");
  }),
);

it.effect("long and multiline names keep the destination through Matter's cleaner", () =>
  Effect.gen(function* () {
    const { quark, project } = yield* running();
    const long = yield* quark.agent.describe(projectTools.item, {
      project: project.id,
      item: { kind: "file", path: "/not-on-disk/notes", title: "T".repeat(200) },
    });
    expect(long).toMatch(/^Add T+… to Apartment$/u);
    expect([...(long ?? "")].length).toBeLessThanOrEqual(120);
    expect(
      yield* quark.agent.describe(projectTools.item, {
        project: project.id,
        item: { kind: "file", path: "/not-on-disk/Draft\nSecond line" },
      }),
    ).toBe("Add Draft Second line to Apartment");
    expect(
      yield* quark.agent.describe(projectTools.editProject, {
        project: project.id,
        name: "Launch",
        mainName: "Theo",
        section: "Testing",
        instructions: "New rules",
      }),
    ).toBe("Edit Apartment: name, main agent, section, instructions");
  }),
);

it.effect("renames keep both name starts, an ellipsis and the clause after the destination", () =>
  Effect.gen(function* () {
    const { quark, project } = yield* running();
    yield* quark.call(projectsService.editProject, {
      project: project.id,
      name: "A".repeat(64),
      mainName: "Reader",
      section: null,
    });
    for (const end of ["Test", "Prod"]) {
      const title = "R".repeat(60) + end;
      expect(
        yield* quark.agent.describe(projectTools.editProject, { project: project.id, name: title }),
      ).toMatch(/^Rename A+… to R+…$/u);
      expect(
        yield* quark.agent.describe(projectTools.editProject, {
          project: project.id,
          mainName: title,
        }),
      ).toMatch(/^Rename A+…'s main agent to R+…$/u);
    }
    const other = yield* running();
    const item = {
      kind: "link" as const,
      url: "https://example.test/rename",
      title: "A".repeat(200),
    };
    yield* other.quark.call(projectsService.addItems, { project: other.project.id, items: [item] });
    for (const end of ["Test", "Prod"]) {
      expect(
        yield* other.quark.agent.describe(projectTools.item, {
          project: other.project.id,
          item: { ...item, title: "R".repeat(196) + end },
        }),
      ).toMatch(/^Rename A+… to R+… in Apartment$/u);
    }
  }),
);
