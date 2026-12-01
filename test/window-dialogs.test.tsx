// @vitest-environment jsdom
// The dialogs: a new project, with its engine, and a project's names and section.

import type { QuarkClient } from "@matter/sdk/window";
import { act } from "react";
import { expect, test } from "vitest";
import type { OfferedEngine } from "../src/service.js";
import {
  all,
  button,
  click,
  draw,
  engines,
  hold,
  menuitems,
  one,
  press,
  REFUSED,
  refusing,
  requested,
  sectioned,
  store,
  type,
} from "./window-harness.js";

/** A client whose folder picker answers `folder`. */
const picking = (folder: string) =>
  ({ pickDirectory: async () => folder }) as unknown as QuarkClient;
/** The New project form, opened from the sidebar. */
const newProject = async () => {
  await click(button("New project"));
  return one("dialog", "New project");
};
const fieldIn = (dialog: Element, name: string) =>
  one<HTMLInputElement | HTMLTextAreaElement>("textbox", name, dialog);
/** The engines Matter's menu offers in `dialog`, each by the name it reads first, once opened. */
const offeredIn = async (dialog: Element) => {
  await click(button("Agent", dialog));
  return all("option", undefined, one("listbox", "Agent", dialog));
};
/** Picks the engine named `name` from the menu in `dialog`. */
const pickEngine = async (dialog: Element, name: string) => {
  const choice = (await offeredIn(dialog)).find((each) => each.textContent?.includes(name));
  if (!(choice instanceof HTMLElement)) throw new Error(`No engine ${name}`);
  await click(choice);
};

test("a project's page edits its names and its section in a dialog that saves when the person says, one call for all of it", async () => {
  await draw({ project: "p2" }, { store: sectioned });
  await click(button("Edit project"));
  const dialog = () => one("dialog", "Edit project");
  const field = (name: string) => one<HTMLInputElement>("textbox", name, dialog());
  expect(field("Name").value).toBe("Garden");
  expect(field("Main agent").value).toBe("Gardener");
  expect(field("Section").value).toBe("Work");
  // The field says what a section is.
  expect(
    document.getElementById(field("Section").getAttribute("aria-describedby") ?? "")?.textContent,
  ).toBe("A heading in the sidebar that groups projects");
  const offered = document.getElementById(field("Section").getAttribute("list") ?? "");
  expect([...(offered?.querySelectorAll("option") ?? [])].map((each) => each.value)).toEqual([
    "Home",
    "Work",
  ]);
  // Nothing changed, nothing to save, and Escape puts it away.
  expect(button("Save", dialog()).disabled).toBe(true);
  await press(field("Name"), "Escape");
  expect(all("dialog")).toEqual([]);
  await click(button("Edit project"));
  // What the person wrote holds it open against Escape; Cancel puts it all away.
  await type(field("Name"), "Yard");
  await press(field("Name"), "Escape");
  expect(field("Name").value).toBe("Yard");
  await click(button("Cancel", dialog()));
  expect(all("dialog")).toEqual([]);
  expect(requested).toEqual([]);
  await click(button("Edit project"));
  expect(field("Name").value).toBe("Garden");
  await type(field("Name"), " Yard ");
  await type(field("Main agent"), " Mira ");
  await type(field("Section"), " Outdoors ");
  await click(button("Save", dialog()));
  expect(requested).toEqual([
    ["editProject", { project: "p2", name: "Yard", mainName: "Mira", section: "Outdoors" }],
  ]);
  expect(all("dialog")).toEqual([]);
  // Left empty, no section; a name left empty can't save.
  requested.length = 0;
  await click(button("Edit project"));
  await type(field("Section"), "  ");
  await click(button("Save", dialog()));
  expect(requested).toEqual([
    ["editProject", { project: "p2", name: "Garden", mainName: "Gardener", section: null }],
  ]);
  await click(button("Edit project"));
  await type(field("Main agent"), "  ");
  expect(button("Save", dialog()).disabled).toBe(true);
});

test("what the person left alone in the form follows what another window changes, and only what they wrote is theirs to save", async () => {
  await draw({ project: "p2" }, { store: sectioned, page: "form" });
  await click(button("Edit project"));
  const renamed = {
    ...sectioned,
    projects: sectioned.projects.map((each) =>
      each.id === "p2" ? { ...each, name: "Plot" } : each,
    ),
    conversations: sectioned.conversations.map((each) =>
      each.id === "c2" ? { ...each, name: "Mira" } : each,
    ),
    sections: sectioned.sections.map((each) =>
      each.id === "s2" ? { ...each, name: "Office" } : each,
    ),
  };
  await draw({}, { store: renamed, page: "form" });
  const dialog = one("dialog", "Edit project");
  const field = (name: string) => one<HTMLInputElement>("textbox", name, dialog);
  expect(field("Section").value).toBe("Office");
  expect(field("Name").value).toBe("Plot");
  expect(field("Main agent").value).toBe("Mira");
  // Nothing of theirs: nothing to save.
  expect(button("Save", dialog).disabled).toBe(true);
  await type(field("Name"), "Yard");
  await click(button("Save", dialog));
  expect(requested).toEqual([
    ["editProject", { project: "p2", name: "Yard", mainName: "Mira", section: "Office" }],
  ]);
});

test("a refused edit says why in the dialog and keeps what was written", async () => {
  refusing.add("editProject");
  await draw({ project: "p2" }, { store: sectioned });
  await click(button("Edit project"));
  const dialog = one("dialog", "Edit project");
  const name = one<HTMLInputElement>("textbox", "Name", dialog);
  await type(name, "Yard");
  await click(button("Save", dialog));
  expect(requested).toHaveLength(1);
  expect(one("dialog", "Edit project").textContent).toContain(REFUSED);
  expect(name.value).toBe("Yard");
});

test("a project's menu in the sidebar opens the same form, for any project", async () => {
  await draw({ project: "p2" }, { store: sectioned });
  await click(button("Options for Attic"));
  expect(menuitems()).toEqual([
    "Rename project…",
    "Generate name",
    "Edit project…",
    "Move to section",
    "Delete project…",
  ]);
  await click(one("menuitem", "Edit project…"));
  const dialog = one("dialog", "Edit project");
  expect(one<HTMLInputElement>("textbox", "Name", dialog).value).toBe("Attic");
  await type(one<HTMLInputElement>("textbox", "Name", dialog), "Loft");
  await click(button("Save", dialog));
  expect(requested).toEqual([
    ["editProject", { project: "p4", name: "Loft", mainName: "Keeper", section: "Home" }],
  ]);
});

test("deleting a project is asked from its row's menu, never one press from its page's head", async () => {
  await draw({ project: "p2" }, { store: sectioned });
  expect(all("button", "Delete project")).toHaveLength(0);
  await click(button("Options for Attic"));
  await click(one("menuitem", "Delete project…"));
  const dialog = one("dialog", "Delete project “Attic”?");
  await click(button("Delete", dialog));
  expect(requested).toEqual([["deleteProject", { project: "p4" }]]);
});

test("a new project's section is optional: one picked or typed goes with it, none left empty", async () => {
  const client = { pickDirectory: async () => "/work/new-kitchen" } as unknown as QuarkClient;
  await draw({}, { client, store: sectioned });
  const create = async (section?: string) => {
    await click(button("New project"));
    await click(button("Choose the folder its agents work in"));
    const dialog = one("dialog", "New project");
    const field = one<HTMLInputElement>("textbox", "Section", dialog);
    expect(field.value).toBe("");
    // The sections there are, to pick from.
    const offered = document.getElementById(field.getAttribute("list") ?? "");
    expect([...(offered?.querySelectorAll("option") ?? [])].map((each) => each.value)).toEqual([
      "Home",
      "Work",
    ]);
    if (section !== undefined) await type(field, section);
    await click(button("Create"));
  };
  await create();
  await create(" Outdoors ");
  await create("   ");
  const sections = requested.map(([, input]) => (input as { section?: string }).section);
  expect(sections).toEqual([undefined, "Outdoors", undefined]);
  expect(requested[0]?.[1]).not.toHaveProperty("section");
});

test("a new project takes its folder's name, its agent's name for the main agent, and the person's instructions", async () => {
  const client = { pickDirectory: async () => "/work/new-kitchen" } as unknown as QuarkClient;
  await draw({}, { client });
  await click(button("New project"));
  await click(button("Choose the folder its agents work in"));
  const dialog = one("dialog", "New project");
  expect(one<HTMLInputElement>("textbox", "Name", dialog).value).toBe("New kitchen");
  // No name to invent: the main agent goes by its agent's, renamed later in Edit project.
  expect(all("textbox", "Main agent", dialog)).toEqual([]);
  expect(button("Create").disabled).toBe(false);
  await pickEngine(dialog, "Codex");
  await type(one<HTMLTextAreaElement>("textbox", "Instructions", dialog), "Oak only.");
  await click(button("Create"));
  expect(requested).toEqual([
    [
      "createProject",
      {
        name: "New kitchen",
        mainName: "Codex",
        folder: "/work/new-kitchen",
        engine: "codex",
        instructions: "Oak only.",
      },
    ],
  ]);
  expect(() => button("Create")).toThrow();
});

test("opened to make a project, as Matter's palette does, the window shows the New project form once", async () => {
  await draw({ new: true });
  await click(button("Cancel", one("dialog", "New project")));
  // Put away, it stays away as the window's state changes.
  await draw({}, { store: { ...store, sections: [{ id: "s1", name: "Home" }] } });
  expect(all("dialog")).toEqual([]);
});

test("a project that couldn't be made says why in the form, which keeps all that was written", async () => {
  refusing.add("createProject");
  await draw({}, { client: picking("/work/new-kitchen") });
  const dialog = await newProject();
  await click(button("Choose the folder its agents work in"));
  await type(fieldIn(dialog, "Instructions"), "Oak only.");
  await click(button("Create"));
  expect(requested).toHaveLength(1);
  expect(one("dialog", "New project").textContent).toContain(REFUSED);
  expect(fieldIn(dialog, "Name").value).toBe("New kitchen");
  expect(fieldIn(dialog, "Instructions").value).toBe("Oak only.");
  expect(button("Create").disabled).toBe(false);
});

test("a project being made shows so, and the form can't be put away until it is", async () => {
  await draw({}, { client: picking("/work/new-kitchen") });
  const dialog = await newProject();
  await click(button("Choose the folder its agents work in"));
  const answer = hold("createProject");
  await click(button("Create"));
  expect(button("Creating…", dialog).disabled).toBe(true);
  expect(button("Cancel", dialog).disabled).toBe(true);
  await answer();
  expect(all("dialog")).toEqual([]);
});

test("a new project waits for its folder: a name alone doesn't make one", async () => {
  await draw({});
  const dialog = await newProject();
  await type(fieldIn(dialog, "Name"), "Kitchen");
  expect(button("Create").disabled).toBe(true);
  await act(async () => fieldIn(dialog, "Name").form?.requestSubmit());
  expect(requested).toEqual([]);
});

test("a new project starts on the person's default agent, which Matter picks as it makes the main agent: no engine is asked for", async () => {
  const before = engines.offered;
  // Whatever Matter lists first, Claude among them or not, isn't the default.
  engines.offered = [...before].reverse();
  try {
    await draw({}, { client: picking("/work/lease") });
    const dialog = await newProject();
    expect(button("Agent", dialog).textContent).toBe("Your default");
    // No engine is named, so no limits are said.
    expect(dialog.textContent).not.toContain("Messages wait for the turn to end");
    await click(button("Choose the folder its agents work in"));
    await click(button("Create"));
    const asked = requested.find(([method]) => method === "createProject")?.[1];
    expect(asked).toMatchObject({ folder: "/work/lease" });
    expect(asked).not.toHaveProperty("engine");
    expect(asked).not.toHaveProperty("mainName");
  } finally {
    engines.offered = before;
  }
});

test("a new project's instructions Projects can't keep say so, and the project isn't made", async () => {
  await draw({}, { client: picking("/work/new-kitchen") });
  const dialog = await newProject();
  await click(button("Choose the folder its agents work in"));
  await type(fieldIn(dialog, "Instructions"), "Oak only.\u2029Ask first.");
  expect(all("alert", undefined, dialog)).toHaveLength(1);
  expect(button("Create").disabled).toBe(true);
  await act(async () => fieldIn(dialog, "Name").form?.requestSubmit());
  expect(requested).toEqual([]);
  await type(fieldIn(dialog, "Instructions"), "Oak only.\nAsk first.");
  expect(all("alert", undefined, dialog)).toEqual([]);
  expect(button("Create").disabled).toBe(false);
});

test.each([
  {
    id: "opencode",
    fork: "same-folder",
    asksEveryTime: false,
    limit: "New chats from here stay in the same folder",
    permission: undefined,
  },
  {
    id: "pi",
    fork: "anywhere",
    asksEveryTime: true,
    limit: undefined,
    permission: "Under Decides when to ask, each change still asks",
  },
  {
    id: "antigravity",
    fork: "none",
    asksEveryTime: false,
    limit: undefined,
    permission: undefined,
  },
] satisfies (Pick<OfferedEngine, "id" | "fork" | "asksEveryTime"> & {
  limit: string | undefined;
  permission: string | undefined;
})[])(
  "offers $id by the name Matter lists it under, with its own limits, where a new project picks one",
  async ({ id, fork, asksEveryTime, limit, permission }) => {
    const before = engines.offered;
    engines.offered = [
      {
        id,
        name: "Lease Reader",
        fork,
        asksEveryTime,
      },
    ];
    try {
      const client: QuarkClient = {
        openSettings() {},
        pickFile: async () => null,
        pickDirectory: async () => "/work/lease",
        pickSaveFile: async () => null,
        pathOf: () => null,
        placeFile: async () => "/work/lease/dropped",
        fileUrl: (path) => path,
        openPath: async () => {},
        showInFolder: async () => {},
        openExternal: async () => {},
        handToDraft: async () => {},
      };
      await draw({}, { client });
      await click(button("New project"));
      const dialog = one("dialog", "New project");
      // The person's default, then Matter's one engine; Claude, not offered, isn't there.
      const offered = await offeredIn(dialog);
      expect(offered.map((each) => each.getAttribute("title"))).toEqual([
        "Your default",
        "Lease Reader",
      ]);
      const reader = offered[1];
      if (!(reader instanceof HTMLElement)) throw new Error("No Lease Reader");
      await click(reader);
      // Picked, its limits are said under it.
      expect(button("Agent", dialog).textContent).toBe("Lease Reader");
      if (limit) expect(dialog.textContent).toContain(limit);
      else expect(dialog.textContent).not.toContain("New chats from here");
      if (permission) expect(dialog.textContent).toContain(permission);
      await click(button("Choose the folder its agents work in"));
      await click(button("Create"));
      expect(requested).toContainEqual([
        "createProject",
        expect.objectContaining({ engine: id, mainName: "Lease Reader" }),
      ]);
    } finally {
      engines.offered = before;
    }
  },
);

test("a project's form being saved takes no more writing: what is saved is what closes it", async () => {
  await draw({ project: "p2" }, { store: sectioned });
  await click(button("Edit project"));
  const dialog = () => one("dialog", "Edit project");
  const name = () => one<HTMLInputElement>("textbox", "Name", dialog());
  await type(name(), "Yard");
  const answer = hold("editProject");
  await click(button("Save", dialog()));
  expect(name().closest("fieldset")?.disabled).toBe(true);
  // The wait shows where the person pressed, and nothing else is offered meanwhile.
  expect(button("Saving…", dialog()).disabled).toBe(true);
  expect(button("Cancel", dialog()).disabled).toBe(true);
  await answer();
  expect(all("dialog")).toEqual([]);
});
