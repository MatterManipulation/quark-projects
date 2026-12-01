// @vitest-environment jsdom
// Sections and dragging: projects grouped under quiet headings that fold,
// moved from their menus or by a drag.

import { act } from "react";
import { expect, test } from "vitest";
import type { Store } from "../src/model.js";
import { PROJECT_DRAG } from "../ui/dragging.js";
import {
  again,
  all,
  button,
  chatOf,
  click,
  draw,
  heading,
  hold,
  live,
  menuitems,
  nameOf,
  one,
  panel,
  press,
  projectNames,
  REFUSED,
  refusing,
  requested,
  sectioned,
  sidebar,
  type,
} from "./window-harness.js";

test("projects with no section sit at the top with no heading, then each section under its quiet heading, in the person's order", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  expect(all("group", undefined, sidebar()).map(nameOf)).toEqual(["Home", "Work"]);
  expect(projectNames(sidebar())).toEqual(["Apartment", "Attic", "Garden", "Shed"]);
  expect(projectNames(one("group", "Home"))).toEqual(["Attic"]);
  expect(projectNames(one("group", "Work"))).toEqual(["Garden", "Shed"]);
  expect(heading("Work").getAttribute("aria-expanded")).toBe("true");
  // No heading without a section.
  await draw({ project: "p1" });
  expect(all("group", undefined, sidebar())).toEqual([]);
});

test("a section folds at its heading, which shows a dot only folded and only if something inside needs the person, in danger's colour when failed", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  // Garden needs the person: open, the section's heading says nothing of it.
  await click(heading("Work"));
  const folded = heading("Work Paused");
  expect(folded.getAttribute("aria-expanded")).toBe("false");
  expect(one("img", "Paused", folded).getAttribute("data-state")).toBe("asks");
  expect(projectNames(one("group", "Work"))).toEqual([]);
  // One section's fold leaves the other.
  expect(projectNames(one("group", "Home"))).toEqual(["Attic"]);
  await click(heading("Home"));
  expect(heading("Home").getAttribute("aria-expanded")).toBe("false");
  // Attic rests: nothing to say.
  expect(all("img", undefined, heading("Home"))).toEqual([]);
  await click(heading("Work Paused"));
  expect(projectNames(one("group", "Work"))).toEqual(["Garden", "Shed"]);
  expect(heading("Work").getAttribute("aria-expanded")).toBe("true");

  await again();
  await draw(
    { project: "p1" },
    {
      store: sectioned,
      value: { ...live, agents: { ...live.agents, mp3: { problem: { message: "Gone" } } } },
    },
  );
  await click(heading("Work"));
  expect(one("img", "Failed", heading("Work Failed")).getAttribute("data-state")).toBe("failed");
});

test("going into a project opens the section that holds it, and the person can fold it again", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  await click(heading("Work"));
  expect(projectNames(one("group", "Work"))).toEqual([]);
  // From what a search finds: the section was folded, the person is in it now.
  await type(one<HTMLInputElement>("searchbox", "Find"), "Shed");
  await click(button("Shed", one("list", "Found")));
  await type(one<HTMLInputElement>("searchbox", "Find"), "");
  expect(button("Shed").getAttribute("aria-current")).toBe("page");
  expect(heading("Work").getAttribute("aria-expanded")).toBe("true");
  await click(heading("Work"));
  expect(heading("Work Paused").getAttribute("aria-expanded")).toBe("false");
  expect(button("Shed").closest("[hidden]")).toBeTruthy();
  // Into another project of the same section, it opens again.
  await type(one<HTMLInputElement>("searchbox", "Find"), "Garden");
  await click(button("Garden", one("list", "Found")));
  await type(one<HTMLInputElement>("searchbox", "Find"), "");
  expect(heading("Work").getAttribute("aria-expanded")).toBe("true");
  expect(button("Garden Paused").closest("[hidden]")).toBeNull();
});

test("going into a chat of the project the person is in opens its section too", async () => {
  const inHome = {
    ...sectioned,
    projects: sectioned.projects.map((each) =>
      each.id === "p1" ? { ...each, section: "s1" } : each,
    ),
  };
  await draw({ project: "p1" }, { store: inHome });
  await click(heading("Home"));
  await type(one<HTMLInputElement>("searchbox", "Find"), "Kitchen");
  await click(button("Kitchen budget Apartment", one("list", "Found")));
  await type(one<HTMLInputElement>("searchbox", "Find"), "");
  expect(button("Kitchen budget Paused").closest("[hidden]")).toBeNull();
  // Folded again, it stays so as what the window draws from changes.
  await click(heading("Home"));
  await draw({ project: "p1" }, { store: { ...inHome } });
  expect(heading("Home Paused").getAttribute("aria-expanded")).toBe("false");
});

test("a fold keeps what the projects inside held open", async () => {
  await draw(
    { project: "p2" },
    {
      store: {
        ...sectioned,
        conversations: [
          ...sectioned.conversations,
          chatOf("h9", "Survey", 1, { project: "p2", kept: { as: "archived", at: 2 } }),
        ],
      },
    },
  );
  await click(button("Archived 1"));
  expect(button("Survey")).toBeTruthy();
  await click(heading("Work"));
  expect(all("button", "Survey").filter((each) => !each.closest("[hidden]"))).toEqual([]);
  await click(heading("Work Paused"));
  expect(button("Archived 1").getAttribute("aria-expanded")).toBe("true");
  expect(button("Survey").closest("[hidden]")).toBeNull();
});

test("a project's menu moves it up and down its group, what can't be done not offered", async () => {
  const yard = {
    ...(sectioned.projects[1] as Store["projects"][number]),
    id: "p5",
    name: "Yard",
    conversation: "c5",
    position: 4,
  };
  await draw(
    { project: "p1" },
    {
      store: {
        ...sectioned,
        projects: [...sectioned.projects, yard],
        conversations: [
          ...sectioned.conversations,
          {
            kind: "main",
            id: "c5",
            project: "p5",
            key: "mp5",
            name: "Yarder",
            engine: "claude",
            at: 0,
            paused: false,
          },
        ],
      },
    },
  );
  const options = (project: string) => click(button(`Options for ${project}`));
  // Work holds Garden, Shed and Yard; Home only Attic.
  await options("Attic");
  expect(menuitems()).toEqual([
    "Rename project…",
    "Generate name",
    "Edit project…",
    "Move to section",
    "Delete project…",
  ]);
  await click(button("Options for Attic"));
  await options("Garden");
  expect(menuitems()).toEqual([
    "Rename project…",
    "Generate name",
    "Edit project…",
    "Move down",
    "Move to section",
    "Delete project…",
  ]);
  await click(one("menuitem", "Move down"));
  await options("Shed");
  expect(menuitems()).toEqual([
    "Rename project…",
    "Generate name",
    "Edit project…",
    "Move up",
    "Move down",
    "Move to section",
    "Delete project…",
  ]);
  await click(one("menuitem", "Move down"));
  await options("Yard");
  expect(menuitems()).toEqual([
    "Rename project…",
    "Generate name",
    "Edit project…",
    "Move up",
    "Move to section",
    "Delete project…",
  ]);
  await click(one("menuitem", "Move up"));
  await options("Shed");
  await click(one("menuitem", "Move up"));
  expect(requested).toEqual([
    ["moveProject", { project: "p2", section: "Work", before: "p5" }],
    ["moveProject", { project: "p3", section: "Work", before: null }],
    ["moveProject", { project: "p5", section: "Work", before: "p3" }],
    ["moveProject", { project: "p3", section: "Work", before: "p2" }],
  ]);
  // Those with no section move among themselves the same way.
  requested.length = 0;
  await options("Apartment");
  expect(menuitems()).toEqual([
    "Rename project…",
    "Generate name",
    "Edit project…",
    "Move to section",
    "Delete project…",
  ]);
});

test("a project moves from its menu to another section, a new one or none; what it can't do isn't offered", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  const moveTo = async (project: string) => {
    await click(button(`Options for ${project}`));
    await click(one("menuitem", "Move to section"));
  };
  // In none: the sections there are, and a new one.
  await moveTo("Apartment");
  expect(menuitems()).toEqual(["Home", "Work", "New section…"]);
  await click(one("menuitem", "Work"));
  expect(all("menu")).toEqual([]);
  // In one: the others, a new one, and none.
  await moveTo("Garden");
  expect(menuitems()).toEqual(["Home", "New section…", "Remove from section"]);
  await click(one("menuitem", "Remove from section"));
  await moveTo("Attic");
  await click(one("menuitem", "Work"));
  expect(requested).toEqual([
    ["moveProject", { project: "p1", section: "Work", before: null }],
    ["moveProject", { project: "p2", section: null, before: null }],
    ["moveProject", { project: "p4", section: "Work", before: null }],
  ]);
});

test("a new section is a name typed in the project's menu: Enter moves it there, nothing typed does nothing, Escape leaves all as it was", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  const options = button("Options for Apartment");
  await click(options);
  expect(document.activeElement).toBe(one("menuitem", "Rename project…"));
  // A press outside puts it away.
  await act(async () => {
    sidebar().dispatchEvent(new Event("pointerdown", { bubbles: true }));
  });
  expect(all("menu")).toEqual([]);
  await click(options);
  await click(one("menuitem", "Move to section"));
  await click(one("menuitem", "New section…"));
  const name = () => one<HTMLInputElement>("textbox", "Section name");
  expect(document.activeElement).toBe(name());
  await press(name(), "Enter");
  await type(name(), "   ");
  await press(name(), "Enter");
  // An Enter that ends composing a character isn't the person's Enter.
  await type(name(), "Ș");
  await act(async () => {
    name().dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }),
    );
  });
  expect(requested).toEqual([]);
  await type(name(), " Outdoors ");
  await press(name(), "Escape");
  expect(all("textbox", "Section name")).toEqual([]);
  expect(requested).toEqual([]);
  expect(document.activeElement).toBe(options);
  await click(options);
  await click(one("menuitem", "Move to section"));
  await click(one("menuitem", "New section…"));
  expect(name().value).toBe("");
  await type(name(), " Outdoors ");
  // Its Enter ends here: on the button the keyboard is back on, it would open the menu again.
  expect(await press(name(), "Enter")).toBe(false);
  expect(requested).toEqual([
    ["moveProject", { project: "p1", section: "Outdoors", before: null }],
  ]);
  expect(all("textbox", "Section name")).toEqual([]);
  expect(document.activeElement).toBe(options);
});

test("a move refused says why on the project", async () => {
  refusing.add("moveProject");
  await draw({ project: "p1" }, { store: sectioned });
  await click(button("Options for Attic"));
  await click(one("menuitem", "Move to section"));
  await click(one("menuitem", "Remove from section"));
  expect(one("region", "Attic", sidebar()).textContent).toContain(REFUSED);
  // A new one refused says so there too: the menu has gone, and it doesn't hide it.
  await click(button("Options for Apartment"));
  await click(one("menuitem", "Move to section"));
  await click(one("menuitem", "New section…"));
  await type(one<HTMLInputElement>("textbox", "Section name"), "Outdoors");
  await press(one("textbox", "Section name"), "Enter");
  expect(all("menu")).toEqual([]);
  expect(one("region", "Apartment", sidebar()).textContent).toContain(REFUSED);
});

test("a section's menu renames it and moves it up and down, what can't be done not offered", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  await click(button("Options for Home"));
  expect(menuitems()).toEqual(["Rename section…", "Generate name", "Move down"]);
  await click(one("menuitem", "Move down"));
  await click(button("Options for Work"));
  expect(menuitems()).toEqual(["Rename section…", "Generate name", "Move up"]);
  await click(one("menuitem", "Move up"));
  await click(button("Options for Work"));
  await click(one("menuitem", "Rename section…"));
  const name = one<HTMLInputElement>("textbox", "Section name");
  expect(name.value).toBe("Work");
  await type(name, "Office");
  await press(name, "Enter");
  expect(requested).toEqual([
    ["moveSection", { section: "s1", direction: "down" }],
    ["moveSection", { section: "s2", direction: "up" }],
    ["renameSection", { section: "s2", name: "Office" }],
  ]);
  expect(all("textbox", "Section name")).toEqual([]);
});

test("a section's and a project's Generate name keep the name Projects gives, by their own renames", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  await click(button("Options for Work"));
  await click(one("menuitem", "Generate name"));
  await click(button("Options for Garden"));
  await click(one("menuitem", "Generate name"));
  const garden = sectioned.projects.find((each) => each.name === "Garden");
  const main = sectioned.conversations.find((each) => each.id === garden?.conversation);
  expect(requested).toEqual([
    ["nameSection", { section: "s2" }],
    ["renameSection", { section: "s2", name: "Workshop" }],
    ["nameProject", { project: garden?.id }],
    // Its main agent's name and its section stay as they are.
    [
      "editProject",
      { project: garden?.id, name: "Flat renovation", mainName: main?.name, section: "Work" },
    ],
  ]);
});

test("a section moved in vain says why at the section", async () => {
  refusing.add("moveSection");
  await draw({ project: "p1" }, { store: sectioned });
  await click(button("Options for Work"));
  await click(one("menuitem", "Move up"));
  expect(one("group", "Work").textContent).toContain(REFUSED);
});

test("a section named as a menu's own item is that section, and the item is still what it was", async () => {
  await draw(
    { project: "p1" },
    {
      store: {
        ...sectioned,
        sections: [
          { id: "s1", name: "New section…" },
          { id: "s2", name: "No section" },
        ],
      },
    },
  );
  await click(button("Options for Attic"));
  await click(one("menuitem", "Move to section"));
  // Attic is in the first: the other, then what the menu always offers.
  expect(menuitems()).toEqual(["No section", "New section…", "Remove from section"]);
  await click(all("menuitem", "No section")[0] as HTMLElement);
  await click(button("Options for Garden"));
  await click(one("menuitem", "Move to section"));
  await click(one("menuitem", "Remove from section"));
  await click(button("Options for Apartment"));
  await click(one("menuitem", "Move to section"));
  expect(menuitems()).toEqual(["New section…", "No section", "New section…"]);
  await click(all("menuitem", "New section…")[0] as HTMLElement);
  expect(requested).toEqual([
    ["moveProject", { project: "p4", section: "No section", before: null }],
    ["moveProject", { project: "p2", section: null, before: null }],
    ["moveProject", { project: "p1", section: "New section…", before: null }],
  ]);
  await click(button("Options for Apartment"));
  await click(one("menuitem", "Move to section"));
  await click(all("menuitem", "New section…")[1] as HTMLElement);
  expect(one<HTMLInputElement>("textbox", "Section name").value).toBe("");
});

test("a section in the middle moves both ways, and one alone only renames", async () => {
  await draw(
    { project: "p1" },
    {
      store: {
        ...sectioned,
        sections: [...sectioned.sections, { id: "s3", name: "Yard" }],
      },
    },
  );
  await click(button("Options for Work"));
  expect(menuitems()).toEqual(["Rename section…", "Generate name", "Move up", "Move down"]);
  await again();
  await draw(
    { project: "p1" },
    {
      store: {
        ...sectioned,
        projects: sectioned.projects.filter((each) => each.section !== "s1"),
        sections: [{ id: "s2", name: "Work" }],
      },
    },
  );
  await click(button("Options for Work"));
  expect(menuitems()).toEqual(["Rename section…", "Generate name"]);
});

test("a rename the service refuses, onto another section's name, says why at the section, even if the person left the menu meanwhile", async () => {
  refusing.add("renameSection");
  await draw({ project: "p1" }, { store: sectioned });
  await click(button("Options for Work"));
  await click(one("menuitem", "Rename section…"));
  const name = one<HTMLInputElement>("textbox", "Section name");
  await type(name, "Home");
  await press(name, "Enter");
  expect(requested).toEqual([["renameSection", { section: "s2", name: "Home" }]]);
  expect(all("menu")).toEqual([]);
  expect(one("group", "Work").textContent).toContain(REFUSED);
  expect(all("group", undefined, sidebar()).map(nameOf)).toEqual(["Home", "Work"]);
});

/** What a drag carries, as the browser's `dataTransfer` shows it to the handlers. */
const carrying = (...types: string[]) => {
  const data = new Map(types.map((type) => [type, ""]));
  return {
    get types() {
      return [...data.keys()];
    },
    setData: (type: string, value: string) => void data.set(type, value),
    getData: (type: string) => data.get(type) ?? "",
    files: [],
    effectAllowed: "uninitialized",
  };
};
type Carried = ReturnType<typeof carrying>;
/** A drag event on `element`: answers whether its handlers took it, as a browser
 * lets a drop only where a dragover was taken. */
const drag = async (
  element: Element,
  type: "dragstart" | "dragover" | "dragleave" | "drop" | "dragend",
  dataTransfer: Carried,
  { clientY = 0, relatedTarget = null }: { clientY?: number; relatedTarget?: Node | null } = {},
) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    dataTransfer: { value: dataTransfer },
    clientY: { value: clientY },
    relatedTarget: { value: relatedTarget },
  });
  await act(async () => element.dispatchEvent(event));
  return event.defaultPrevented;
};
/** A project in the sidebar, laid out as a browser would: 40 pixels tall. */
const laidOut = (project: string) => {
  const element = one("region", project, sidebar());
  element.getBoundingClientRect = () => ({ top: 100, height: 40 }) as DOMRect;
  return element;
};
const UPPER = { clientY: 110 };
const LOWER = { clientY: 130 };
const start = async (row: string) => {
  const carried = carrying();
  await drag(button(row, sidebar()), "dragstart", carried);
  return carried;
};
const lineOn = (project: string) => one("region", project, sidebar()).getAttribute("data-drop");
/** Every line the sidebar shows, by the project it is at. */
const linesShown = () =>
  all("region", undefined, sidebar()).flatMap((each) => {
    const line = each.getAttribute("data-drop");
    return line ? [[each.getAttribute("aria-label"), line]] : [];
  });
const lit = () =>
  [...sidebar().querySelectorAll("[data-over]")].map(
    (each) => each.getAttribute("aria-label") ?? each.textContent,
  );

test("a project's row drags, carrying its own kind of data, no file and no text, and a click still opens it", async () => {
  await draw({ project: "p2" });
  const row = button("Apartment Paused");
  expect(row.getAttribute("draggable")).toBe("true");
  const carried = await start("Apartment Paused");
  expect(carried.types).toEqual([PROJECT_DRAG]);
  expect(carried.getData(PROJECT_DRAG)).toBe("p1");
  expect(carried.effectAllowed).toBe("move");
  await drag(row, "dragend", carried);
  await click(row);
  expect(row.getAttribute("aria-current")).toBe("page");
});

test("a dragged project shows a line where it lands, among another group's projects, and goes there in one call", async () => {
  await draw({ project: "p2" }, { store: sectioned });
  const carried = await start("Apartment Paused");
  // Garden's upper half: before it.
  expect(await drag(laidOut("Garden"), "dragover", carried, UPPER)).toBe(true);
  expect(lineOn("Garden")).toBe("before");
  expect(lit()).toEqual(["Work"]);
  // Its lower half is Shed's upper: one place, one line.
  expect(await drag(laidOut("Garden"), "dragover", carried, LOWER)).toBe(true);
  expect(lineOn("Garden")).toBeNull();
  expect(lineOn("Shed")).toBe("before");
  // Past the last, at the group's end, and no other group's.
  expect(await drag(laidOut("Shed"), "dragover", carried, LOWER)).toBe(true);
  expect(linesShown()).toEqual([["Shed", "end"]]);
  // A line in one group at a time.
  expect(await drag(laidOut("Attic"), "dragover", carried, UPPER)).toBe(true);
  expect(lineOn("Shed")).toBeNull();
  expect(lit()).toEqual(["Home"]);
  // Dropped: the place under the pointer, and no line after.
  expect(await drag(laidOut("Garden"), "drop", carried, LOWER)).toBe(true);
  expect(requested).toEqual([["moveProject", { project: "p1", section: "Work", before: "p3" }]]);
  expect(lit()).toEqual([]);
  expect(lineOn("Shed")).toBeNull();
});

test("a project moves within its group: the line shows where, and where it already is takes no drop", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  const carried = await start("Garden Paused");
  // On itself, and just after itself, it wouldn't move.
  for (const [project, at] of [
    ["Garden", UPPER],
    ["Garden", LOWER],
    ["Shed", UPPER],
  ] as const) {
    expect(await drag(laidOut(project), "dragover", carried, at)).toBe(false);
    expect(await drag(laidOut(project), "drop", carried, at)).toBe(false);
  }
  expect(lit()).toEqual([]);
  expect(requested).toEqual([]);
  // Past Shed it does.
  expect(await drag(laidOut("Shed"), "dragover", carried, LOWER)).toBe(true);
  expect(lineOn("Shed")).toBe("end");
  await drag(laidOut("Shed"), "drop", carried, LOWER);
  expect(requested).toEqual([["moveProject", { project: "p2", section: "Work", before: null }]]);
  // Already last, the heading's place, the end, is where it is.
  requested.length = 0;
  const last = await start("Shed");
  expect(await drag(heading("Work"), "dragover", last)).toBe(false);
  expect(await drag(heading("Work"), "drop", last)).toBe(false);
  expect(requested).toEqual([]);
  await drag(button("Shed"), "dragend", last);
  // Up past Garden, to the group's start.
  const up = await start("Shed");
  await drag(laidOut("Garden"), "drop", up, UPPER);
  expect(requested).toEqual([["moveProject", { project: "p3", section: "Work", before: "p2" }]]);
});

test("the open project's chats are no places: a drop there lands before or after the whole project", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  const carried = await start("Attic");
  laidOut("Apartment");
  const inside = button("Kitchen budget Paused");
  expect(await drag(inside, "dragover", carried, UPPER)).toBe(true);
  expect(lineOn("Apartment")).toBe("before");
  expect(await drag(inside, "dragover", carried, LOWER)).toBe(true);
  expect(lineOn("Apartment")).toBe("end");
  await drag(inside, "drop", carried, LOWER);
  expect(requested).toEqual([["moveProject", { project: "p4", section: null, before: null }]]);
});

test("a drop on a section's heading goes at its end, and a folded section keeps folded, even with the open project in it", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  // Unfolded, the line shows that end.
  const carried = await start("Apartment");
  expect(await drag(heading("Work"), "dragover", carried)).toBe(true);
  expect(lineOn("Shed")).toBe("end");
  await drag(button("Apartment"), "dragend", carried);
  await click(heading("Home"));
  const again = await start("Apartment");
  expect(await drag(heading("Home"), "dragover", again)).toBe(true);
  expect(lit()).toEqual(["Home"]);
  expect(await drag(heading("Home"), "drop", again)).toBe(true);
  expect(requested).toEqual([["moveProject", { project: "p1", section: "Home", before: null }]]);
  expect(heading("Home").getAttribute("aria-expanded")).toBe("false");
  // The move comes back: the open project is in the folded section, which stays so.
  await draw(
    { project: "p1" },
    {
      store: {
        ...sectioned,
        projects: sectioned.projects.map((each) =>
          each.id === "p1" ? { ...each, section: "s1", position: 4 } : each,
        ),
      },
    },
  );
  expect(heading("Home Paused").getAttribute("aria-expanded")).toBe("false");
});

test("while a project with a section drags, a quiet No section target shows, even with no project there, and takes it out", async () => {
  const none = {
    ...sectioned,
    projects: sectioned.projects.map((each) => ({ ...each, section: each.section ?? "s1" })),
  };
  await draw({ project: "p2" }, { store: none });
  expect(sidebar().textContent).not.toContain("No section");
  const carried = await start("Garden Paused");
  const target = [...sidebar().querySelectorAll("[data-section='']")].find(
    (each) => each.textContent === "No section",
  ) as HTMLElement;
  expect(await drag(target, "dragover", carried)).toBe(true);
  expect(lit()).toContain("No section");
  await drag(target, "drop", carried);
  expect(requested).toEqual([["moveProject", { project: "p2", section: null, before: null }]]);
  expect(sidebar().textContent).not.toContain("No section");

  // A project with none has none to go to; those with none take it by their rows too.
  await again();
  requested.length = 0;
  await draw({ project: "p2" }, { store: sectioned });
  const loose = await start("Apartment Paused");
  expect(sidebar().textContent).not.toContain("No section");
  await drag(button("Apartment Paused"), "dragend", loose);
  const out = await start("Attic");
  expect(sidebar().textContent).toContain("No section");
  // The target and the projects with none are one group, lit as one.
  await drag(laidOut("Apartment"), "dragover", out, UPPER);
  expect(sidebar().querySelectorAll("[data-section=''][data-over]")).toHaveLength(2);
  await drag(laidOut("Apartment"), "drop", out, UPPER);
  expect(requested).toEqual([["moveProject", { project: "p4", section: null, before: "p1" }]]);
});

test("a drag that ends without a drop leaves all as it was, and leaving the sidebar puts the line away", async () => {
  await draw({ project: "p2" }, { store: sectioned });
  const carried = await start("Attic");
  await drag(laidOut("Garden"), "dragover", carried, UPPER);
  // Within the sidebar it stays; out of it, it goes.
  await drag(laidOut("Garden"), "dragleave", carried, { relatedTarget: laidOut("Shed") });
  expect(lineOn("Garden")).toBe("before");
  await drag(laidOut("Garden"), "dragleave", carried, { relatedTarget: null });
  expect(lineOn("Garden")).toBeNull();
  await drag(laidOut("Garden"), "dragover", carried, UPPER);
  // Escape ends it, as the browser does.
  await drag(button("Attic"), "dragend", carried);
  expect(lineOn("Garden")).toBeNull();
  expect(lit()).toEqual([]);
  expect(sidebar().textContent).not.toContain("No section");
  expect(requested).toEqual([]);
});

test("a drag whose project another window moved away shows nothing more, even if it comes back", async () => {
  await draw({ project: "p1" }, { store: sectioned, page: "away" });
  const carried = await start("Attic");
  await drag(laidOut("Garden"), "dragover", carried, UPPER);
  expect(lineOn("Garden")).toBe("before");
  expect(sidebar().textContent).toContain("No section");
  const moved = (section: string) => ({
    ...sectioned,
    projects: sectioned.projects.map((each) => (each.id === "p4" ? { ...each, section } : each)),
  });
  await draw({}, { store: moved("s2"), page: "away" });
  expect(lit()).toEqual([]);
  expect(lineOn("Garden")).toBeNull();
  expect(sidebar().textContent).not.toContain("No section");
  await draw({}, { store: moved("s1"), page: "away" });
  expect(sidebar().textContent).not.toContain("No section");
  expect(await drag(laidOut("Garden"), "dragover", carried, UPPER)).toBe(false);
});

test("the sidebar takes only a project dragged from it: not files, and not another window's project; the panel takes no project", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  const files = carrying("Files");
  for (const element of [laidOut("Garden"), heading("Work")]) {
    expect(await drag(element, "dragover", files, UPPER)).toBe(false);
    expect(await drag(element, "drop", files, UPPER)).toBe(false);
  }
  expect(lit()).toEqual([]);
  expect(requested).toEqual([]);
  // Its type, but no row of this window started it.
  const elsewhere = carrying(PROJECT_DRAG);
  expect(await drag(laidOut("Garden"), "dragover", elsewhere, UPPER)).toBe(false);
  // A file over the panel's drop area is the panel's; a project isn't.
  const area = one("region", "Files and links", panel());
  expect(await drag(area, "dragover", files)).toBe(true);
  await drag(area, "dragleave", files);
  const carried = await start("Attic");
  expect(await drag(area, "dragover", carried)).toBe(false);
  expect(area.getAttribute("data-dragging")).toBeNull();
  // A file dragged while a stale project drag was never ended is still no project.
  expect(await drag(laidOut("Garden"), "dragover", files, UPPER)).toBe(false);
});

test("a drop refused says why on the project, where its menu's would", async () => {
  refusing.add("moveProject");
  await draw({ project: "p2" }, { store: sectioned });
  const carried = await start("Apartment Paused");
  await drag(heading("Work"), "drop", carried);
  expect(one("region", "Apartment", sidebar()).textContent).toContain(REFUSED);
});

test("a project whose move is saving takes no other until then, by its menu or by hand", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  /** Garden's own row, which drags it. */
  const row = () => all("button", undefined, one("region", "Garden", sidebar()))[0];
  const answer = hold("moveProject");
  await click(button("Options for Garden"));
  await click(one("menuitem", "Move down"));
  await click(button("Options for Garden"));
  expect(menuitems()).toEqual([]);
  expect(row()?.getAttribute("draggable")).toBe("false");
  // Another project's is its own.
  await click(button("Options for Shed"));
  expect(menuitems()).not.toEqual([]);
  await press(document.activeElement ?? document.body, "Escape");
  await answer();
  await click(button("Options for Garden"));
  expect(menuitems()).not.toEqual([]);
  expect(row()?.getAttribute("draggable")).toBe("true");
  expect(requested.filter(([name]) => name === "moveProject")).toHaveLength(1);
});

test("a section whose rename or move is saving takes no other until then", async () => {
  await draw({ project: "p1" }, { store: sectioned });
  const answer = hold("moveSection");
  await click(button("Options for Home"));
  await click(one("menuitem", "Move down"));
  await click(button("Options for Home"));
  expect(menuitems()).toEqual([]);
  await answer();
  await click(button("Options for Home"));
  expect(menuitems()).toEqual(["Rename section…", "Generate name", "Move down"]);
});

test.each(["contextmenu", "ContextMenu", "F10"])(
  "section actions open on its heading through %s",
  async (way) => {
    await draw({ project: "p1" }, { store: sectioned });
    const target = heading("Home");
    await act(() => {
      target.focus();
      target.dispatchEvent(
        way === "contextmenu"
          ? new MouseEvent(way, { bubbles: true, cancelable: true })
          : new KeyboardEvent("keydown", {
              key: way,
              shiftKey: way === "F10",
              bubbles: true,
              cancelable: true,
            }),
      );
    });
    expect(menuitems()).toEqual(["Rename section…", "Generate name", "Move down"]);
    await press(document.activeElement ?? target, "Escape");
    expect(document.activeElement).toBe(target);
  },
);
