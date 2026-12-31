// @vitest-environment jsdom
// The project's panel: the person's instructions, files and links, and gluons.

import type { GluonRef } from "@matter/sdk";
import type { QuarkClient } from "@matter/sdk/window";
import { act } from "react";
import { expect, test } from "vitest";
import { INSTRUCTIONS_CHARS, type Store } from "../src/model.js";
import {
  again,
  all,
  button,
  click,
  draw,
  hold,
  linesOf,
  nameOf,
  one,
  panel,
  press,
  REFUSED,
  refusing,
  refusingOnce,
  requested,
  store,
  type,
} from "./window-harness.js";

test("the person's instructions read as text beside the conversation, and are written in a dialog that saves when they say", async () => {
  await draw({ project: "p1" });
  // Read as words, not a field to type in; short ones whole.
  expect(all("textbox", "Instructions", panel())).toEqual([]);
  expect(panel().textContent).toContain("Keep costs under 2000.");
  expect(all("button", "Show all", panel())).toEqual([]);
  await click(button("Edit instructions", panel()));
  const field = () => one<HTMLTextAreaElement>("textbox", "Instructions", one("dialog"));
  expect(field().value).toBe("Keep costs under 2000.");
  await type(field(), "Spend freely.");
  await click(button("Cancel", one("dialog")));
  expect(all("dialog")).toEqual([]);
  expect(requested).toEqual([]);
  await click(button("Edit instructions", panel()));
  expect(field().value).toBe("Keep costs under 2000.");
  await type(field(), "Keep costs under 2000.\nAsk before signing.  ");
  await click(button("Save", one("dialog")));
  expect(requested).toEqual([
    [
      "setInstructions",
      { project: "p1", instructions: "Keep costs under 2000.\nAsk before signing." },
    ],
  ]);
  expect(all("dialog")).toEqual([]);
});

test("instructions being written stay until saved or put away: Escape keeps them, a refused save says why, the keyboard saves", async () => {
  refusing.add("setInstructions");
  await draw({ project: "p1" });
  const edit = () => button("Edit instructions", panel());
  const field = () => one<HTMLTextAreaElement>("textbox", "Instructions", one("dialog"));
  const press = (init: KeyboardEventInit) =>
    act(async () => {
      field().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init }));
    });
  // Nothing written yet: Escape puts the dialog away.
  await click(edit());
  await press({ key: "Escape" });
  expect(all("dialog")).toEqual([]);
  edit().focus();
  await click(edit());
  await type(field(), "Ask before signing.");
  await press({ key: "Escape" });
  expect(field().value).toBe("Ask before signing.");
  await press({ key: "Enter", metaKey: true });
  expect(requested).toEqual([
    ["setInstructions", { project: "p1", instructions: "Ask before signing." }],
  ]);
  expect(one("dialog").textContent).toContain(REFUSED);
  expect(field().value).toBe("Ask before signing.");
  await click(button("Cancel", one("dialog")));
  // The keyboard is back where the person opened it.
  expect(document.activeElement).toBe(edit());
});

test("instructions the person left alone follow what an agent or another window changes, and only what they wrote is theirs to save", async () => {
  await draw({ project: "p1" }, { page: "form" });
  await click(button("Edit instructions", panel()));
  const field = () => one<HTMLTextAreaElement>("textbox", "Instructions", one("dialog"));
  const edited = {
    ...store,
    projects: store.projects.map((each) =>
      each.id === "p1" ? { ...each, instructions: "Ask before signing." } : each,
    ),
  };
  await draw({}, { store: edited, page: "form" });
  expect(field().value).toBe("Ask before signing.");
  expect(button("Save", one("dialog")).disabled).toBe(true);
  await type(field(), "Ask twice.");
  await click(button("Save", one("dialog")));
  expect(requested).toEqual([["setInstructions", { project: "p1", instructions: "Ask twice." }]]);
});

test("long instructions show their first lines, and all of them once the person asks", async () => {
  // Laid out, they run past the lines the panel shows.
  const runOn = (property: "scrollHeight" | "clientHeight", value: number) =>
    Object.defineProperty(HTMLElement.prototype, property, {
      configurable: true,
      get: () => value,
    });
  runOn("scrollHeight", 400);
  runOn("clientHeight", 200);
  try {
    await draw({ project: "p1" });
    expect(button("Show all", panel()).getAttribute("aria-expanded")).toBe("false");
    await click(button("Show all", panel()));
    expect(button("Show less", panel()).getAttribute("aria-expanded")).toBe("true");
    await click(button("Show less", panel()));
    expect(button("Show all", panel())).toBeTruthy();
  } finally {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollHeight");
    Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
  }
});

test("instructions read with their Markdown: emphasis, line breaks, links that open in the browser, headings as lines of them", async () => {
  const opened: string[] = [];
  const client = {
    openExternal: async (url: string) => {
      opened.push(url);
    },
  } as unknown as QuarkClient;
  const written =
    "Keep **two** quotes.\nAsk first.\n\n# Rules\n\nSee [the lease](https://example.com/lease).";
  await draw(
    { project: "p1" },
    {
      client,
      store: {
        ...store,
        projects: store.projects.map((each) =>
          each.id === "p1" ? { ...each, instructions: written } : each,
        ),
      },
    },
  );
  // One newline is a line break, as the person wrote it; a heading is a line of them.
  expect(linesOf(one("region", "Instructions", panel()))).toEqual([
    "Instructions",
    "Keep two quotes.",
    "Ask first.",
    "Rules",
    "See the lease.",
    "Edit instructions",
  ]);
  expect(all("heading", "Rules", panel())).toEqual([]);
  await click(one("link", "the lease", panel()));
  expect(opened).toEqual(["https://example.com/lease"]);
});

test("a link in the instructions that can't open says why, until one opens, and stays the same link", async () => {
  const asked: string[] = [];
  const client = {
    openExternal: async (url: string) => {
      asked.push(url);
      if (!url.startsWith("https:")) throw new Error("Only web URLs can be opened");
    },
  } as unknown as QuarkClient;
  const written =
    "See [the notes](./notes.md), [the file](file:///tmp/notes.md) and [the lease](https://example.com/lease).";
  await draw(
    { project: "p1" },
    {
      client,
      store: {
        ...store,
        projects: store.projects.map((each) =>
          each.id === "p1" ? { ...each, instructions: written } : each,
        ),
      },
    },
  );
  const notes = one("link", "the notes", panel());
  await click(notes);
  expect(panel().textContent).toContain("Only web URLs can be opened");
  // The update keeps the link where the keyboard left it.
  expect(one("link", "the notes", panel())).toBe(notes);
  await click(one("link", "the lease", panel()));
  expect(panel().textContent).not.toContain("Only web URLs can be opened");
  // Markdown clears an address like this one's: there is none to ask Matter about.
  await click(one("link", "the file", panel()));
  expect(panel().textContent).toContain("Only web links open from here.");
  expect(asked).toEqual(["./notes.md", "https://example.com/lease"]);
});

test("a project without instructions offers to write them", async () => {
  await draw({ project: "p2" });
  await click(button("Write instructions", panel()));
  expect(one<HTMLTextAreaElement>("textbox", "Instructions", one("dialog")).value).toBe("");
});

test("files and links the project's agents see are added and removed beside the conversation", async () => {
  await draw({ project: "p1" });
  await click(button("Remove https://example.com/lease"));
  await click(button("Add link"));
  await type(one<HTMLInputElement>("textbox", "Link", panel()), "https://example.com/plan");
  await click(button("Add"));
  expect(requested).toEqual([
    ["removeItem", { project: "p1", item: { kind: "link", url: "https://example.com/lease" } }],
    ["addItems", { project: "p1", items: [{ kind: "link", url: "https://example.com/plan" }] }],
  ]);
  // Added, the link being written is put away.
  expect(all("textbox", "Link", panel())).toEqual([]);
});

test("a link written while the last one saves stays written when that one lands, for its own Add", async () => {
  await draw({ project: "p1" });
  await click(button("Add link"));
  const field = () => one<HTMLInputElement>("textbox", "Link", panel());
  const answer = hold("addItems");
  await type(field(), "https://example.com/plan");
  await click(button("Add"));
  await type(field(), "https://example.com/budget");
  await answer();
  expect(field().value).toBe("https://example.com/budget");
  await click(button("Add"));
  expect(requested).toEqual([
    ["addItems", { project: "p1", items: [{ kind: "link", url: "https://example.com/plan" }] }],
    ["addItems", { project: "p1", items: [{ kind: "link", url: "https://example.com/budget" }] }],
  ]);
  expect(all("textbox", "Link", panel())).toEqual([]);
});

test("a link is added only as a web address, and one refused stays written, saying why", async () => {
  refusingOnce.add("addItems");
  await draw({ project: "p1" });
  await click(button("Add link"));
  const field = () => one<HTMLInputElement>("textbox", "Link", panel());
  const files = () => one("region", "Files and links", panel());
  for (const text of [
    "file:///work/plan.pdf",
    "javascript:alert(1)",
    "example.com/plan",
    "https://example.com/the plan",
  ]) {
    await type(field(), text);
    expect(button("Add", files()).disabled).toBe(true);
    await act(async () => field().form?.requestSubmit());
  }
  expect(requested).toEqual([]);
  await type(field(), "https://example.com/plan");
  await click(button("Add", files()));
  expect(files().textContent).toContain(REFUSED);
  expect(field().value).toBe("https://example.com/plan");
  await click(button("Add", files()));
  expect(all("textbox", "Link", panel())).toEqual([]);
  expect(files().textContent).not.toContain(REFUSED);
  expect(requested).toEqual([
    ["addItems", { project: "p1", items: [{ kind: "link", url: "https://example.com/plan" }] }],
    ["addItems", { project: "p1", items: [{ kind: "link", url: "https://example.com/plan" }] }],
  ]);
});

test("while a file or link is being removed, none other offers Remove until it is done", async () => {
  const plan = { kind: "link" as const, url: "https://example.com/plan" };
  await draw(
    { project: "p1" },
    { store: withP1({ items: [...(store.projects[0]?.items ?? []), plan] }) },
  );
  const answer = hold("removeItem");
  await click(button("Remove https://example.com/lease"));
  expect(button("Remove https://example.com/plan").disabled).toBe(true);
  await answer();
  expect(button("Remove https://example.com/plan").disabled).toBe(false);
});

/** Apartment, changed as `changes` say. */
const withP1 = (changes: Partial<Store["projects"][number]>): Store => ({
  ...store,
  projects: store.projects.map((each) => (each.id === "p1" ? { ...each, ...changes } : each)),
});
/** Projects' section of gluons, around Matter's list of the same name. */
const gluons = () => all("region", "Gluons", panel())[0] as Element;
/** The gluons the person can take off the list, by what takes each off. */
const removable = () =>
  all("button", undefined, gluons())
    .map(nameOf)
    .filter((name) => name.startsWith("Remove"));

test("the gluons a project holds show beside its files and links, in Matter's list, and what the person changes saves", async () => {
  await draw({ project: "p1" });
  expect(removable()).toEqual(["Remove Checkout"]);
  await click(button("Remove Checkout"));
  // The list as it shows, saved whole.
  expect(requested).toEqual([["setGluons", { project: "p1", gluons: [] }]]);
  await again();
  await draw({ project: "p2" });
  expect(removable()).toEqual([]);
});

// Fails if each file waits for the one before: a person who opened another
// project meanwhile lost those still waiting, and nothing said so.
test("files dropped together are added together", async () => {
  const client = { pathOf: (file: File) => `/work/${file.name}` } as unknown as QuarkClient;
  await draw({ project: "p2" }, { client });
  const drop = new Event("drop", { bubbles: true, cancelable: true });
  const files = [new File(["a"], "lease.pdf"), new File(["b"], "plan.pdf")];
  Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], files } });
  await act(async () => one("region", "Files and links", panel()).dispatchEvent(drop));
  expect(requested).toEqual([
    [
      "addItems",
      {
        project: "p2",
        items: [
          { kind: "file", path: "/work/lease.pdf" },
          { kind: "file", path: "/work/plan.pdf" },
        ],
      },
    ],
  ]);
});

test("of more files than a project holds, one more than fits is sent, so its refusal says why", async () => {
  const client = { pathOf: (file: File) => `/work/${file.name}` } as unknown as QuarkClient;
  await draw({ project: "p2" }, { client });
  const drop = new Event("drop", { bubbles: true, cancelable: true });
  const files = Array.from({ length: 30 }, (_, n) => new File(["a"], `${n}.pdf`));
  Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], files } });
  await act(async () => one("region", "Files and links", panel()).dispatchEvent(drop));
  expect(requested).toEqual([
    [
      "addItems",
      {
        project: "p2",
        items: files.slice(0, 21).map(({ name }) => ({ kind: "file", path: `/work/${name}` })),
      },
    ],
  ]);
});

test("gluons taken off while the last change saves stay off, and each change saves in turn", async () => {
  const release: GluonRef = {
    ...(store.projects[0]?.gluons[0] as GluonRef),
    id: "s2",
    title: "Release",
  };
  const checkout = store.projects[0]?.gluons[0] as GluonRef;
  await draw({ project: "p1" }, { store: withP1({ gluons: [checkout, release] }) });
  const first = hold("setGluons");
  await click(button("Remove Checkout"));
  const second = hold("setGluons");
  await click(button("Remove Release"));
  expect(removable()).toEqual([]);
  // The first lands, as Matter shows it: Release is still held there, and its
  // removal still saving.
  await first();
  await draw({ project: "p1" }, { store: withP1({ gluons: [release] }) });
  expect(removable()).toEqual([]);
  await second();
  await draw({ project: "p1" }, { store: withP1({ gluons: [] }) });
  expect(removable()).toEqual([]);
  expect(requested).toEqual([
    ["setGluons", { project: "p1", gluons: [release] }],
    ["setGluons", { project: "p1", gluons: [] }],
  ]);
});

test("a gluon taken off and put back while its removal saves stays on, as each save lands", async () => {
  const checkout = store.projects[0]?.gluons[0] as GluonRef;
  await draw({ project: "p1" });
  const first = hold("setGluons");
  await click(button("Remove Checkout"));
  const second = hold("setGluons");
  await click(button("Undo", gluons()));
  expect(removable()).toEqual(["Remove Checkout"]);
  // The removal lands, as Matter shows it: putting it back is still saving.
  await first();
  await draw({ project: "p1" }, { store: withP1({ gluons: [] }) });
  expect(removable()).toEqual(["Remove Checkout"]);
  await second();
  await draw({ project: "p1" }, { store: withP1({ gluons: [checkout] }) });
  expect(removable()).toEqual(["Remove Checkout"]);
  expect(requested).toEqual([
    ["setGluons", { project: "p1", gluons: [] }],
    ["setGluons", { project: "p1", gluons: [checkout] }],
  ]);
});

test("gluons whose change was refused say why, and show as the project holds them again, with what another window added", async () => {
  refusing.add("setGluons");
  const checkout = store.projects[0]?.gluons[0] as GluonRef;
  const release: GluonRef = { ...checkout, id: "s2", title: "Release" };
  await draw({ project: "p1" });
  await click(button("Remove Checkout"));
  expect(gluons().textContent).toContain(REFUSED);
  await draw({ project: "p1" }, { store: withP1({ gluons: [checkout, release] }) });
  expect(removable()).toContain("Remove Release");
});

test("a file that couldn't be added says why", async () => {
  const client = { pathOf: (file: File) => `/work/${file.name}` } as unknown as QuarkClient;
  await draw({ project: "p2" }, { client });
  refusingOnce.add("addItems");
  const drop = new Event("drop", { bubbles: true, cancelable: true });
  const files = [new File(["a"], "lease.pdf"), new File(["b"], "plan.pdf")];
  Object.defineProperty(drop, "dataTransfer", { value: { types: ["Files"], files } });
  await act(async () => one("region", "Files and links", panel()).dispatchEvent(drop));
  expect(requested.map(([name]) => name)).toEqual(["addItems"]);
  expect(one("region", "Files and links", panel()).textContent).toContain(REFUSED);
});

test("a file or link that can't open where it lives says why, until one opens", async () => {
  let opens = true;
  const client = {
    openExternal: async () => {
      if (!opens) throw new Error("No browser to open it in.");
    },
  } as unknown as QuarkClient;
  await draw({ project: "p1" }, { client });
  const files = () => one("region", "Files and links", panel());
  opens = false;
  await click(button("https://example.com/lease", files()));
  expect(files().textContent).toContain("No browser to open it in.");
  opens = true;
  await click(button("https://example.com/lease", files()));
  expect(files().textContent).not.toContain("No browser to open it in.");
});

test("the keyboard is back on Add link once the link being written is put away", async () => {
  await draw({ project: "p1" });
  await click(button("Add link"));
  await press(one("textbox", "Link", panel()), "Escape");
  expect(document.activeElement).toBe(button("Add link"));
});

test("instructions being saved take no more writing: what is saved is what closes the dialog", async () => {
  await draw({ project: "p1" });
  await click(button("Edit instructions"));
  const dialog = () => one("dialog", "Instructions");
  const field = () => one<HTMLTextAreaElement>("textbox", "Instructions", dialog());
  await type(field(), "Keep costs under 3000.");
  const answer = hold("setInstructions");
  await click(button("Save", dialog()));
  expect(field().closest("fieldset")?.disabled).toBe(true);
  // The wait shows where the person pressed, and nothing else is offered meanwhile.
  expect(button("Saving…", dialog()).disabled).toBe(true);
  expect(button("Cancel", dialog()).disabled).toBe(true);
  await answer();
  expect(all("dialog")).toEqual([]);
});

test("instructions Projects can't keep say so and don't save: another kind of line break, or past the limit", async () => {
  await draw({ project: "p1" });
  await click(button("Edit instructions"));
  const dialog = () => one("dialog", "Instructions");
  const field = () => one<HTMLTextAreaElement>("textbox", "Instructions", dialog());
  for (const text of ["Ask first.\u2028Then sign.", "a".repeat(INSTRUCTIONS_CHARS + 1)]) {
    await type(field(), text);
    expect(all("alert", undefined, dialog())).toHaveLength(1);
    expect(button("Save", dialog()).disabled).toBe(true);
    await act(async () => field().form?.requestSubmit());
  }
  expect(requested).toEqual([]);
  await type(field(), "Ask first.\nThen sign.");
  expect(all("alert", undefined, dialog())).toEqual([]);
  expect(button("Save", dialog()).disabled).toBe(false);
});

test.each(["contextmenu", "ContextMenu", "F10"])(
  "folder actions open on the folder through %s",
  async (way) => {
    await draw({ project: "p1" });
    const target = button("Show the folder", panel());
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
    expect(all("menuitem").map(nameOf)).toEqual(["Show folder", "Copy folder path"]);
    await press(document.activeElement ?? target, "Escape");
    expect(document.activeElement).toBe(target);
  },
);
