// @vitest-environment jsdom
// In the hand a window is its list, the page over it and the project's own page over that.
import type { QuarkClient } from "@matter/sdk/window";
import { act } from "react";
import { afterEach, expect, test, vi } from "vitest";
import {
  all,
  answers,
  atRest,
  back,
  boxesOpen,
  button,
  chatOf,
  click,
  draw,
  handed,
  hold,
  inSight,
  inTheHand,
  live,
  NOW,
  named,
  nameOf,
  one,
  pageShown,
  picks,
  refusingOnce,
  region,
  requested,
  rows,
  sidebar,
  store,
  texts,
  type,
  widen,
} from "./window-harness.js";

const seeds = {
  ...store,
  conversations: [
    ...store.conversations.map((each) => ({ ...each, paused: false })),
    chatOf("h2", "Seed list", NOW - 3 * 60_000, { project: "p2" }),
  ],
};
/** What the page's "…" holds, the first; the project's own page's is the second. */
const more = (at: 0 | 1) => all("region", "More")[at] as Element;
/** A confirm takes no yes for its first 0.6 s on a phone: a second tap can't answer it. */
const armed = () => act(() => new Promise<void>((done) => setTimeout(done, 700)));
/** The project's own page. */
const home = (name: string) => all("region", name).at(-1) as Element;

test("the list has each project with its chats, and one tap opens a chat or starts one in any of them", async () => {
  vi.setSystemTime(NOW);
  inTheHand();
  await draw({ project: "p1" }, { store: seeds });
  expect(rows("Garden")).toEqual(["Garden Gardener", "New chat in Garden", "Seed list 3m"]);
  expect(rows("Apartment")).toHaveLength(3);
  await click(button("Seed list 3m", sidebar()));
  expect(picks()).toBe(1);
  expect(handed("chath2")).toBeTruthy();
  await click(button("New chat in Apartment", sidebar()));
  expect(requested).toEqual([["startChat", { project: "p1" }]]);
  // Its bar has the search and New project; the desk's head isn't drawn.
  expect(texts("button", region("Bar Projects"))).toContain("New project");
  expect(all("button", "New chat", sidebar())).toEqual([]);
});

test("a row says under its name why it failed or what it waits for, with nothing to hover", async () => {
  inTheHand();
  await draw(
    { project: "p1" },
    {
      store: seeds,
      value: {
        ...live,
        agents: {
          mp2: { status: { ...atRest, ended: { outcome: "failed", cause: "signedOut" } } },
          chath2: { status: { ...atRest, settled: false, standing: "approval" } },
        },
      },
    },
  );
  const [garden, , seedList] = rows("Garden");
  expect(garden).toContain("Gardener · Signed out · Sign in again, or pick another agent");
  expect(seedList).toContain("Seed list Pending approval");
});

test("a chat's name is its window's, said once, and its page offers what its row does, and Delete", async () => {
  inTheHand();
  await draw({ chat: "h2" }, { store: seeds });
  expect(named.at(-1)).toBe("Seed list");
  expect(all("button", "Rename chat")).toEqual([]);
  expect(all("button", undefined, more(0)).map(nameOf)).toEqual([
    "Pin",
    "Rename chat…",
    "Generate name",
    "Archive",
    "Delete chat…",
  ]);
  await click(button("Rename chat…", more(0)));
  await type(one<HTMLInputElement>("textbox", "Chat title"), "Seeds to buy");
  await click(button("Rename", one("dialog")));
  await click(button("Archive", more(0)));
  await click(button("Delete chat…", more(0)));
  await armed();
  await click(button("Delete", one("dialog")));
  expect(requested).toEqual([
    ["renameChat", { chat: "h2", title: "Seeds to buy" }],
    ["keep", { item: { kind: "chat", id: "h2" }, as: "archived" }],
    ["deleteChat", { chat: "h2" }],
  ]);
});

test("a project's page offers what its row does", async () => {
  inTheHand();
  await draw({ project: "p2" }, { store: seeds });
  expect(all("button", undefined, more(0)).map(nameOf)).toEqual([
    "Rename project…",
    "Generate name",
    "Edit project…",
    "Move up",
    "Move to section",
    "Delete project…",
  ]);
  await click(button("Rename project…", more(0)));
  await type(one<HTMLInputElement>("textbox", "Project name"), "Yard");
  await click(button("Rename", one("dialog")));
  expect(requested).toEqual([
    ["editProject", { project: "p2", name: "Yard", mainName: "Gardener", section: null }],
  ]);
});

test("a project's own page has its chats, then its files, its instructions behind its “…” and New chat in its bar", async () => {
  inTheHand();
  await draw({ chat: "h1" }, { store: seeds });
  const own = home("Apartment");
  expect(all("region", undefined, own).map(nameOf).filter(Boolean)).toEqual(
    expect.arrayContaining(["Chats", "Files and links", "Gluons"]),
  );
  expect(all("region", "Instructions", own)).toEqual([]);
  await click(button("Instructions…", more(1)));
  // Read first, as the desk's panel has them; Edit writes them.
  expect(one("dialog").textContent).toContain("Keep costs under 2000.");
  expect(all("textbox", "Instructions")).toEqual([]);
  await click(button("Edit", one("dialog")));
  expect(one<HTMLTextAreaElement>("textbox", "Instructions").value).toBe("Keep costs under 2000.");
  await click(button("Cancel", one("dialog")));
  const [main] = all("button", undefined, one("region", "Chats", own));
  await click(main as HTMLElement);
  expect(picks()).toBe(1);
  expect(region("Conversation mp1")).toBeTruthy();
  await click(button("New chat", region("Bar Project")));
  expect(requested).toEqual([["startChat", { project: "p1" }]]);
});

test("with no project the list says what one is, and its bar makes the first", async () => {
  inTheHand();
  await draw({}, { store: { ...store, projects: [], conversations: [] } });
  expect(sidebar().textContent).toContain("A project is a folder your agents work in");
  await click(button("New project", region("Bar Projects")));
  expect(one("dialog").textContent).toContain("New project");
});

/** The list's agents, Seed list's at rest since `since`. */
const finished = (since: number) => ({
  ...live,
  agents: {
    chath2: { status: { ...atRest, since, ended: { outcome: "completed" as const } } },
  },
});

test("a chat that finishes after Back is marked in the list and on its project's page until it is in sight again", async () => {
  vi.setSystemTime(NOW);
  inTheHand();
  await draw({ project: "p2" }, { store: seeds, value: finished(NOW - 60_000) });
  const marked = () =>
    [sidebar(), one("region", "Chats", home("Garden"))].map(
      (page) => all("img", "Finished", page).length,
    );
  await click(button("Seed list 3m", sidebar()));
  expect(pageShown()).toBe("item");
  await back();
  expect(pageShown()).toBe("list");
  expect(marked()).toEqual([0, 0]);
  await draw({ project: "p2" }, { store: seeds, value: finished(NOW) });
  expect(marked()).toEqual([1, 1]);
  await click(
    all("button", undefined, one("list", "Chats of Garden", sidebar()))[0] as HTMLElement,
  );
  expect(marked()).toEqual([0, 0]);
});

test("Archived folds again after one of its chats was opened from it", async () => {
  vi.setSystemTime(NOW);
  inTheHand();
  const archived = {
    ...seeds,
    conversations: seeds.conversations.map((each) =>
      each.id === "h2" ? { ...each, kept: { as: "archived" as const, at: NOW } } : each,
    ),
  };
  await draw({ project: "p2" }, { store: archived });
  await click(button("Archived 1", sidebar()));
  await click(button("Seed list 3m", sidebar()));
  await back();
  await click(button("Archived 1", sidebar()));
  expect(rows("Garden")).toEqual(["Garden Gardener", "New chat in Garden", "Archived 1"]);
});

test("a chat or a project deleted from its page leaves the list showing", async () => {
  vi.setSystemTime(NOW);
  inTheHand();
  await draw({ project: "p2" }, { store: seeds });
  await click(button("Seed list 3m", sidebar()));
  expect(pageShown()).toBe("item");
  const without = { ...seeds, conversations: seeds.conversations.filter(({ id }) => id !== "h2") };
  await draw({ project: "p2" }, { store: without });
  expect(pageShown()).toBe("list");
  await click(button("Garden Gardener", sidebar()));
  expect(pageShown()).toBe("item");
  await draw(
    { project: "p2" },
    { store: { ...without, projects: without.projects.filter(({ id }) => id !== "p2") } },
  );
  expect(pageShown()).toBe("list");
});

test("instructions being written stay when the page widens, as a tablet turned", async () => {
  inTheHand();
  await draw({ project: "p1" }, { store: seeds });
  await click(button("Instructions…", more(1)));
  await click(button("Edit", one("dialog")));
  const field = () => one<HTMLTextAreaElement>("textbox", "Instructions", one("dialog"));
  await type(field(), "Ask before signing.");
  await widen();
  expect(field().value).toBe("Ask before signing.");
  await click(button("Save", one("dialog")));
  expect(requested).toEqual([
    ["setInstructions", { project: "p1", instructions: "Ask before signing." }],
  ]);
});

test("a chat deleted from its page leaves its project's main conversation marked as it was", async () => {
  vi.setSystemTime(NOW);
  inTheHand();
  const mainFinished = (since: number) => ({
    ...live,
    agents: {
      mp2: { status: { ...atRest, since, ended: { outcome: "completed" as const } } },
    },
  });
  await draw({ project: "p2" }, { store: seeds, value: mainFinished(NOW - 60_000) });
  await click(button("Seed list 3m", sidebar()));
  const value = mainFinished(NOW);
  await draw({ project: "p2" }, { store: seeds, value });
  const marked = () => all("img", "Finished", sidebar()).length;
  expect(marked()).toBe(1);
  const without = { ...seeds, conversations: seeds.conversations.filter(({ id }) => id !== "h2") };
  await draw({ project: "p2" }, { store: without, value });
  expect(pageShown()).toBe("list");
  expect(marked()).toBe(1);
});

/** Picks a folder in the New project form. */
const client = { pickDirectory: async () => "/work/boat" } as unknown as QuarkClient;
const pickFolder = () => click(button("Choose the folder its agents work in", one("dialog")));

test("a project made while searching opens, over the list", async () => {
  inTheHand();
  await draw({ project: "p1" }, { store: seeds, client });
  await type(one<HTMLInputElement>("searchbox", "Find", sidebar()), "boat");
  await click(button("New project", region("Bar Projects")));
  await pickFolder();
  expect(pageShown()).toBe("list");
  await click(button("Create", one("dialog")));
  expect(all("dialog")).toEqual([]);
  expect(pageShown()).toBe("item");
});

test("Back leaves a New project form with something in it, and puts an empty one away", async () => {
  inTheHand();
  await draw({ project: "p1" }, { store: seeds, client });
  const open = () => click(button("New project", region("Bar Projects")));
  await open();
  await back();
  expect(all("dialog")).toEqual([]);
  await open();
  const words = () => one<HTMLTextAreaElement>("textbox", "Instructions", one("dialog"));
  await type(words(), "Ask before signing.");
  await back();
  expect(words().value).toBe("Ask before signing.");
  await click(button("Cancel", one("dialog")));
  expect(all("dialog")).toEqual([]);
});

test("where the page has no clipboard, Copy folder path says it couldn't", async () => {
  inTheHand();
  await draw({ project: "p1" }, { store: seeds });
  expect(navigator.clipboard).toBeUndefined();
  await click(button("Copy folder path", more(1)));
  expect(home("Apartment").textContent).toContain("Matter couldn't copy the path.");
});

afterEach(() => vi.restoreAllMocks());
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)";
const ANDROID = "Mozilla/5.0 (Linux; Android 16; SM-S911B; wv)";
const held = () => document.activeElement as HTMLTextAreaElement;
const isField = (each: Element | null) => each instanceof HTMLTextAreaElement;
/** The window of a phone that says it is `agent`, and every element that takes
 * the focus from now on: an iPhone's keyboard comes for a field that takes it
 * in the press itself, and stays while it goes from field to field. */
const onPhone = async (agent: string, shown: { project: string } | { chat: string }) => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(agent);
  await draw(shown, { store: seeds });
  const took: Element[] = [];
  document.addEventListener("focusin", ({ target }) => took.push(target as Element));
  return took;
};
const inList = () => button("New chat in Apartment", sidebar());
const inBar = () => button("New chat", region("Bar Project"));
/** What has the focus before anything is answered: in the press itself. */
const pressed = async (on: HTMLElement) => {
  let at: Element | null = null;
  await act(async () => {
    on.click();
    at = document.activeElement;
  });
  return at;
};

test.each([
  ["the list", inList, { project: "p1" }],
  ["its project's page", inBar, { project: "p1" }],
  // One nothing was said in yet is the new chat again.
  ["its project's page over that same chat", inBar, { chat: "h1" }],
])(
  "New chat in %s on an iPhone has a field take the focus in the press itself, and the chat's box goes on from it with what was typed",
  async (_, newChat, shown) => {
    inTheHand();
    const took = await onPhone(IPHONE, shown);
    await boxesOpen(false);
    const answer = hold("startChat");
    expect(isField(await pressed(newChat()))).toBe(true);
    await type(held(), "Tiles");
    await answer();
    // Its chat is there, and its box takes nothing yet.
    expect(handed("chath1")).toBeTruthy();
    await type(held(), "Tiles\nfor");
    await boxesOpen(true);
    expect(held()).toBe(one("textbox", "Message chath1"));
    expect(held().value).toBe("Tiles\nfor");
    // Matter's box took the words as its own: the next key adds to them.
    await type(held(), "Tiles\nfor the hall");
    expect(held().value).toBe("Tiles\nfor the hall");
    expect(took.every(isField)).toBe(true);
  },
);

test("a chat that couldn't be started on an iPhone gives the focus back, and keeps nothing typed for the next", async () => {
  inTheHand();
  await onPhone(IPHONE, { project: "p1" });
  refusingOnce.add("startChat");
  const answer = hold("startChat");
  await pressed(inList());
  await type(held(), "lost");
  await answer();
  expect(isField(held())).toBe(false);
  await click(inList());
  expect(held()).toBe(one("textbox", "Message chath1"));
  expect(held().value).toBe("");
});

test("what was typed before a new chat's box was there goes in it without the focus, once the person put the keyboard away", async () => {
  inTheHand();
  await onPhone(IPHONE, { project: "p1" });
  await boxesOpen(false);
  await click(inList());
  await type(held(), "Tiles");
  await act(async () => held().blur());
  await boxesOpen(true);
  const box = one<HTMLTextAreaElement>("textbox", "Message chath1");
  expect(box.value).toBe("Tiles");
  expect(held()).not.toBe(box);
});

test("Back from a new chat before its box is there lets the keyboard go, and the next New chat takes none of its words", async () => {
  inTheHand();
  await onPhone(IPHONE, { project: "p1" });
  await boxesOpen(false);
  await click(inList());
  await type(held(), "Tiles");
  await back();
  expect(pageShown()).toBe("list");
  expect(isField(held())).toBe(false);
  vi.spyOn(answers, "startChat").mockReturnValue(seeds.conversations.at(-1));
  await click(button("New chat in Garden", sidebar()));
  expect(isField(held())).toBe(true);
  expect(held().value).toBe("");
  await boxesOpen(true);
  expect(held()).toBe(one("textbox", "Message chath2"));
  expect(held().value).toBe("");
});

test.each([
  ["Back", () => back()],
  ["Matter's home", () => inSight(false)],
])(
  "%s from a new chat whose box takes no words lets the keyboard go and ends the wait",
  async (_, leave) => {
    inTheHand();
    await onPhone(IPHONE, { project: "p1" });
    await boxesOpen(false);
    await click(inList());
    await type(held(), "Tiles");
    await leave();
    expect(isField(held())).toBe(false);
    await boxesOpen(true);
    expect(one<HTMLTextAreaElement>("textbox", "Message chath1").value).toBe("");
    expect(isField(held())).toBe(false);
  },
);

test("a chat opened from the list on an iPhone brings no keyboard", async () => {
  inTheHand();
  vi.setSystemTime(NOW);
  const took = await onPhone(IPHONE, { project: "p1" });
  await click(button("Seed list 3m", sidebar()));
  expect(handed("chath2")).toBeTruthy();
  expect(took.filter(isField)).toEqual([]);
});

test.each([
  ["an Android phone", ANDROID, inTheHand],
  ["the desk", IPHONE, () => {}],
])("New chat on %s leaves the focus alone", async (_, agent, place) => {
  place();
  const took = await onPhone(agent, { project: "p1" });
  await click(inList());
  expect(handed("chath1")).toBeTruthy();
  expect(took.filter(isField)).toEqual([]);
});
