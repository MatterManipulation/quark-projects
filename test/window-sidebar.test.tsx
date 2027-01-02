// @vitest-environment jsdom

import { relativeTime } from "@matter/ui";
import { act } from "react";
import { expect, test, vi } from "vitest";
import type { Store } from "../src/model.js";
import { MATCH_END, MATCH_START } from "../src/search.js";
import type { LiveState } from "../src/service.js";
import { agentHue, markPath } from "../ui/marks.js";
import {
  again,
  all,
  atRest,
  button,
  chatOf,
  click,
  draw,
  finding,
  found,
  framed,
  go,
  handed,
  hold,
  inSight,
  live,
  markIn,
  menuitems,
  NOW,
  nameOf,
  one,
  picks,
  press,
  REFUSED,
  refusing,
  refusingOnce,
  region,
  requested,
  rowOptions,
  rows,
  sidebar,
  stateOf,
  store,
  type,
  under,
} from "./window-harness.js";

test("the sidebar shows projects and gives their chats the main agent mark and colour", async () => {
  await draw({ project: "p1" });
  expect(rows("Garden")).toEqual(["Garden Paused", "New chat in Garden", "Options for Garden"]);
  expect(markIn(button("Garden Paused"))).toBe(markPath("mp2"));
  expect(sidebar().textContent).not.toMatch(/Reader|Gardener/);
  expect(handed("mp1").agent).toMatchObject({ key: "mp1", name: "Reader", color: agentHue("mp1") });
  await click(button("Kitchen budget Paused"));
  expect(handed("chath1").agent).toMatchObject({
    key: "chath1",
    name: "Claude",
    color: agentHue("mp1"),
  });
  expect(markIn(region("Conversation chath1"))).toBe(markPath("mp1"));
  expect(handed("chath1").closed).toBeUndefined();
});

test("only the open project hangs its chats on the rail", async () => {
  await draw({ project: "p1" });
  expect(under("Chats of Apartment")).toEqual(["Kitchen budget Paused"]);
  expect(rows("Garden")).toHaveLength(3);
  await click(button("Kitchen budget Paused"));
  expect(button("Kitchen budget Paused").getAttribute("aria-current")).toBe("page");
  await click(button("Garden Paused"));
  expect(rows("Apartment")).toEqual([
    "Apartment Paused",
    "New chat in Apartment",
    "Options for Apartment",
  ]);
});

test("archived chats sit behind one line after the active chats, newest archive first", async () => {
  const kept = {
    ...store,
    conversations: [
      ...store.conversations,
      chatOf("h2", "Old", 8, { kept: { as: "archived", at: 10 } }),
      chatOf("h3", "Recent", 1, { kept: { as: "archived", at: 20 } }),
    ],
  };
  await draw({ project: "p1" }, { store: kept });
  expect(under("Chats of Apartment")).toEqual(["Kitchen budget Paused", "Archived 2"]);
  await click(button("Archived 2"));
  expect(under("Chats of Apartment")).toEqual([
    "Kitchen budget Paused",
    "Archived 2",
    "Recent",
    "Old",
  ]);
});

test("a project without archived chats has no archive line, and an empty project has no rail", async () => {
  await draw({ project: "p1" });
  expect(under("Chats of Apartment")).toEqual(["Kitchen budget Paused"]);
  expect(sidebar().textContent).not.toContain("Archived");
  await go({ project: "p2" });
  expect(all("list", "Chats of Garden")).toEqual([]);
});

test("an archived chat being shown keeps its archive list open", async () => {
  const archived = chatOf("h2", "Movers", 2, { kept: { as: "archived", at: 3 } });
  await draw(
    { chat: "h2" },
    { store: { ...store, conversations: [...store.conversations, archived] } },
  );
  expect(button("Archived 1").getAttribute("aria-expanded")).toBe("true");
  expect(button("Archived 1").disabled).toBe(true);
  expect(button("Movers").getAttribute("aria-current")).toBe("page");
});

test("pinned chats come first in pin order, then active chats newest first", async () => {
  await draw(
    { project: "p1" },
    {
      store: {
        ...store,
        conversations: [
          ...store.conversations,
          chatOf("h2", "First pin", 1, { kept: { as: "pinned", at: 10 } }),
          chatOf("h3", "Last pin", 9, { kept: { as: "pinned", at: 20 } }),
          chatOf("h4", "Newest", 10),
        ],
      },
    },
  );
  expect(under("Chats of Apartment")).toEqual([
    "First pin Pinned",
    "Last pin Pinned",
    "Newest",
    "Kitchen budget Paused",
  ]);
  expect(all("img", "Pinned")).toHaveLength(2);
});

test("a chat's Generate name reads Naming… while Projects names it, then keeps that name", async () => {
  await draw({ project: "p1" }, { store });
  const answer = hold("nameChat");
  await click(rowOptions("chat", "Kitchen budget"));
  await click(one("menuitem", "Generate name"));
  expect(requested.filter(([name]) => name === "nameChat")).toEqual([["nameChat", { chat: "h1" }]]);
  await click(rowOptions("chat", "Kitchen budget"));
  expect(
    one<HTMLButtonElement>("menuitem", "Naming…").getAttribute("aria-disabled") === "true",
  ).toBe(true);
  await press(document.activeElement ?? document.body, "Escape");
  await answer();
  expect(requested.filter(([name]) => name === "renameChat")).toEqual([
    ["renameChat", { chat: "h1", title: "Tile budget" }],
  ]);
});

test("a chat's Rename… makes its row a field: Enter keeps the new title", async () => {
  await draw({ project: "p1" }, { store });
  await click(rowOptions("chat", "Kitchen budget"));
  await click(one("menuitem", "Rename chat…"));
  const field = one<HTMLInputElement>("textbox", "Chat title");
  expect(field.value).toBe("Kitchen budget");
  await type(field, "Tiles");
  await press(field, "Enter");
  expect(requested.filter(([name]) => name === "renameChat")).toEqual([
    ["renameChat", { chat: "h1", title: "Tiles" }],
  ]);
  expect(all("textbox", "Chat title")).toEqual([]);
});

test("chat menus pin, unpin, archive at rest and unarchive, with failed choices shown", async () => {
  const movers = chatOf("h4", "Movers", 2, { kept: { as: "archived", at: 3 } });
  await draw(
    { project: "p1" },
    { store: { ...store, conversations: [...store.conversations, movers] } },
  );
  await click(rowOptions("chat", "Kitchen budget"));
  expect(menuitems()).toEqual(["Pin", "Rename chat…", "Generate name", "Archive"]);
  await click(one("menuitem", "Pin"));
  await click(button("Archived 1"));
  await click(rowOptions("chat", "Movers"));
  expect(menuitems()).toEqual(["Unarchive", "Rename chat…", "Generate name"]);
  await click(one("menuitem", "Unarchive"));
  expect(requested.filter(([name]) => name === "keep")).toEqual([
    ["keep", { item: { kind: "chat", id: "h1" }, as: "pinned" }],
    ["keep", { item: { kind: "chat", id: "h4" }, as: null }],
  ]);
  refusing.add("keep");
  await draw({ project: "p1" }, { store: kitchenKept("pinned") });
  await click(rowOptions("chat", "Kitchen budget"));
  expect(menuitems()).toEqual(["Unpin", "Rename chat…", "Generate name", "Archive"]);
  await click(one("menuitem", "Unpin"));
  expect(one("region", "Apartment", sidebar()).textContent).toContain(REFUSED);
});

test("a row's menu takes the arrow keys round its items, Home and End to its ends, and closes on Tab, the keyboard back on its button", async () => {
  await draw({ project: "p1" });
  const options = button("Options for Apartment");
  await click(options);
  const items = () => all("menuitem");
  const names = items().map(nameOf);
  expect(names.length).toBeGreaterThan(2);
  const focused = () => nameOf(document.activeElement as Element);
  expect(focused()).toBe(names[0]);
  expect(await press(document.activeElement as Element, "ArrowDown")).toBe(false);
  expect(focused()).toBe(names[1]);
  await press(document.activeElement as Element, "End");
  expect(focused()).toBe(names.at(-1));
  await press(document.activeElement as Element, "ArrowDown");
  expect(focused()).toBe(names[0]);
  await press(document.activeElement as Element, "ArrowUp");
  expect(focused()).toBe(names.at(-1));
  await press(document.activeElement as Element, "Home");
  expect(focused()).toBe(names[0]);
  expect(await press(document.activeElement as Element, "Tab")).toBe(false);
  expect(items()).toEqual([]);
  expect(document.activeElement).toBe(options);
});

test("choices from two chat menus save in order", async () => {
  await draw(
    { project: "p1" },
    { store: { ...store, conversations: [...store.conversations, chatOf("h2", "Movers", 8)] } },
  );
  const answer = hold("keep");
  await click(rowOptions("chat", "Kitchen budget"));
  await click(one("menuitem", "Pin"));
  await click(rowOptions("chat", "Movers"));
  await click(one("menuitem", "Archive"));
  await answer();
  expect(requested.filter(([name]) => name === "keep")).toEqual([
    ["keep", { item: { kind: "chat", id: "h1" }, as: "pinned" }],
    ["keep", { item: { kind: "chat", id: "h2" }, as: "archived" }],
  ]);
});

test("the keyboard follows a row the person moves: to where it lands, or to the Archived line folded over it", async () => {
  await draw({ project: "p1" });
  const archive = async (title: string) => {
    await click(rowOptions("chat", title));
    await click(one("menuitem", "Archive"));
  };
  await archive("Kitchen budget");
  expect(document.activeElement).toBe(rowOptions("chat", "Kitchen budget"));
  const kept = (id: string, as: "pinned" | "archived" | undefined) =>
    store.conversations.map((each) =>
      each.id === id && each.kind === "chat" ? { ...each, kept: as && { as, at: 9 } } : each,
    );
  await draw({ project: "p1" }, { store: { ...store, conversations: kept("h1", "archived") } });
  // Kitchen budget waits on the person's Continue: the line says something in it needs them.
  expect(document.activeElement).toBe(button("Archived 1 Paused"));
  await click(button("Archived 1 Paused"));
  await click(rowOptions("chat", "Kitchen budget"));
  await click(one("menuitem", "Unarchive"));
  await draw({ project: "p1" }, { store: { ...store, conversations: kept("h1", undefined) } });
  expect(document.activeElement).toBe(rowOptions("chat", "Kitchen budget"));
});

test("chat menus have distinct names when titles repeat", async () => {
  await draw(
    { project: "p1" },
    {
      store: {
        ...store,
        conversations: [
          ...store.conversations,
          chatOf("h2", "Kitchen budget", Date.UTC(2026, 9, 2, 9)),
        ],
      },
    },
  );
  const menus = all("button", undefined, sidebar())
    .filter((each) => each.getAttribute("aria-haspopup") === "menu")
    .map(nameOf);
  expect(new Set(menus).size).toBe(menus.length);
  expect(
    menus.filter((name) => name.startsWith("Options for chat Kitchen budget, started ")),
  ).toHaveLength(2);
});

test("a folded archive line shows when an archived chat asks for the person, and not when one failed, which the person filed away", async () => {
  // Kitchen budget waits for Continue: it asks for the person.
  await draw({ project: "p1" }, { store: kitchenKept("archived") });
  expect(button("Archived 1 Paused").getAttribute("aria-expanded")).toBe("false");
  await draw(
    { project: "p1" },
    {
      store: kitchenKept("archived"),
      value: { ...live, agents: { ...live.agents, chath1: { problem: { message: "Full" } } } },
    },
  );
  expect(button("Archived 1").getAttribute("aria-expanded")).toBe("false");
  await click(button("Archived 1"));
  expect(button("Archived 1").getAttribute("aria-expanded")).toBe("true");
  // Unfolded, its own row says it failed, and how.
  expect(stateOf("Kitchen budget Full")).toBe("failed");
});

test("the project mark reflects every chat, failure before approval before work", async () => {
  const quiet = {
    ...store,
    conversations: store.conversations.map((each) => ({ ...each, paused: false })),
  };
  const show = async (agents: LiveState["agents"]) => {
    await draw({ project: "p2" }, { store: quiet, value: { ...live, agents } });
  };
  await show({});
  expect(button("Apartment")).toBeTruthy();
  await show({ chath1: { status: { ...atRest, settled: false } } });
  expect(stateOf("Apartment Working")).toBe("working");
  await show({ chath1: { status: { ...atRest, settled: false, standing: "waiting" } } });
  expect(stateOf("Apartment Waiting")).toBe("waiting");
  await show({ chath1: { status: { ...atRest, standing: "approval" } } });
  expect(stateOf("Apartment Pending approval")).toBe("asks");
  await show({
    mp1: { status: { ...atRest, standing: "approval" } },
    chath1: { problem: { message: "Full" } },
  });
  // A failure says itself in the words of what failed.
  expect(stateOf("Apartment Full")).toBe("failed");
});

test("a chat says at its right how it stands and for how long, in Matter's words: at work, waiting on its own work and waiting on the person with their time, a failure as a dot with why in its name, at rest when it last answered", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  const kitchen = store.conversations.find((each) => each.id === "h1");
  if (kitchen?.kind !== "chat") throw new Error("No chat h1");
  const chat = (id: string, name: string, at: number) => ({
    ...kitchen,
    id,
    key: `chat${id}`,
    name,
    paused: false,
    at,
  });
  const minutes = (count: number) => NOW - count * 60_000;
  await draw(
    { project: "p1" },
    {
      store: {
        ...store,
        conversations: [
          ...store.conversations,
          chat("h2", "Bathroom", 7),
          chat("h3", "Hall", 8),
          chat("h4", "Attic", 9),
          chat("h5", "Cellar", 10),
          chat("h6", "Porch", 11),
          chat("h7", "Garage", 12),
        ],
      },
      value: {
        ...live,
        agents: {
          ...live.agents,
          chath2: { status: atRest, answer: { text: "Done.", at: minutes(2) } },
          chath3: { status: { ...atRest, settled: false, since: minutes(4) } },
          chath4: {
            status: {
              ...atRest,
              since: minutes(5),
              ended: { outcome: "failed", cause: "usageLimit" },
            },
          },
          chath5: {
            status: { ...atRest, settled: false, standing: "approval", since: minutes(3) },
          },
          chath7: {
            status: { ...atRest, settled: false, standing: "waiting", since: minutes(6) },
          },
          chath6: {
            status: {
              ...atRest,
              standing: "approval",
              failure: { message: "Gone", guidance: "Start it again" },
            },
          },
        },
      },
    },
  );
  expect(under("Chats of Apartment").slice(0, 7)).toEqual([
    "Garage Waiting for 6 min",
    "Porch Gone · Start it again",
    "Cellar Pending approval for 3 min",
    "Attic Limit reached · Choose another model, or try again later",
    "Hall Working for 4 min",
    `Bathroom ${relativeTime(minutes(2), NOW)}`,
    "Kitchen budget Paused",
  ]);
  // A failure is a dot that says why and what to do in its Tooltip: the row
  // shows only its name beside it, which never gives way to the reason.
  const attic = button("Attic Limit reached · Choose another model, or try again later");
  expect(
    one("img", "Limit reached · Choose another model, or try again later", attic),
  ).toBeTruthy();
  expect(attic.textContent).toBe("Attic");
  // Work under way is Matter's own sign; its time is read in words.
  expect(one("status", "Working", button("Hall Working for 4 min"))).toBeTruthy();
  // Waiting on its own work is still: no working sign moves on its row.
  expect(button("Garage Waiting for 6 min").querySelector('[role="status"]')).toBeNull();
  // What a row says names no agent.
  expect(sidebar().textContent).not.toContain("Reader");
});

test("a chat that finished while the person looked elsewhere is marked until they open it", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  const working = {
    ...live,
    agents: { ...live.agents, chath1: { status: { ...atRest, settled: false, since: NOW } } },
  };
  const unpaused: Store = {
    ...store,
    conversations: store.conversations.map((each) => ({ ...each, paused: false })),
  };
  await draw({ project: "p1" }, { store: unpaused, value: working });
  expect(under("Chats of Apartment")).toEqual(["Kitchen budget Working"]);
  const finished = (at: number) => ({
    ...live,
    agents: {
      ...live.agents,
      chath1: { status: { ...atRest, since: at, ended: { outcome: "completed" as const } } },
    },
  });
  vi.setSystemTime(NOW + 60_000);
  await draw({ project: "p1" }, { store: unpaused, value: finished(NOW + 60_000) });
  expect(under("Chats of Apartment")).toEqual(["Kitchen budget Just finished"]);
  expect(stateOf("Kitchen budget Just finished")).toBe("done");
  // Opening it is looking at it; its mark goes, and stays gone.
  await click(button("Kitchen budget Just finished"));
  expect(under("Chats of Apartment")).toEqual(["Kitchen budget"]);
  // A finish the window saw at rest when it first heard of it is no news.
  await again();
  await draw({ project: "p1" }, { store: unpaused, value: finished(NOW) });
  expect(under("Chats of Apartment")).toEqual(["Kitchen budget"]);
});

test("at the desk a chat that finished in a window another overlaps is not marked: it may be being read", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  framed();
  const unpaused: Store = {
    ...store,
    conversations: store.conversations.map((each) => ({ ...each, paused: false })),
  };
  const at = (since: number) => ({
    ...live,
    agents: { chath1: { status: { ...atRest, since, ended: { outcome: "completed" as const } } } },
  });
  await draw({ chat: "h1" }, { store: unpaused, value: at(NOW - 60_000) });
  await inSight(false);
  await draw({ chat: "h1" }, { store: unpaused, value: at(NOW) });
  expect(under("Chats of Apartment")).toEqual(["Kitchen budget"]);
});

test("working chats offer Pin while resting chats can also be archived", async () => {
  await draw(
    { project: "p1" },
    {
      store: {
        ...store,
        conversations: store.conversations.map((each) => ({ ...each, paused: false })),
      },
      value: {
        ...live,
        agents: { ...live.agents, chath1: { status: { ...atRest, settled: false } } },
      },
    },
  );
  expect(stateOf("Kitchen budget Working")).toBe("working");
  await click(rowOptions("chat", "Kitchen budget"));
  expect(menuitems()).toEqual(["Pin", "Rename chat…", "Generate name"]);
});

test("the sidebar lists each group in the person's order, and the window still opens the newest project made", async () => {
  const reversed = {
    ...store,
    projects: store.projects.map((each, index) => ({ ...each, position: 1 - index })),
  };
  await draw({}, { store: reversed, page: "newest" });
  // Garden was made last, though it sits first.
  expect(
    all("region", undefined, sidebar()).map((each) => each.getAttribute("aria-label")),
  ).toEqual(["Garden", "Apartment"]);
  expect(region("Conversation mp2")).toBeTruthy();
});

test("search finds chat titles and matching words from journals", async () => {
  found.push({
    project: "p1",
    chat: "h1",
    lines: [{ author: "Claude", text: `The ${MATCH_START}deposit${MATCH_END} is high.` }],
  });
  await draw();
  await type(one<HTMLInputElement>("searchbox", "Find"), "deposit");
  expect(under("Found")).toEqual(["Kitchen budget Apartment The deposit is high."]);
  expect(all("mark").map(nameOf)).toEqual(["deposit"]);
  await click(button("Kitchen budget Apartment The deposit is high."));
  expect(handed("chath1")).toBeTruthy();
});

test("opened to find words, as Matter's palette does for what it doesn't list, the sidebar finds them, and the person's own search follows", async () => {
  await draw({ find: "kitchen" });
  const field = one<HTMLInputElement>("searchbox", "Find");
  expect(field.value).toBe("kitchen");
  expect(under("Found")).toEqual(["Kitchen budget Apartment"]);
  await type(field, "lease");
  expect(field.value).toBe("lease");
});

test("a search that finds nothing says so plainly", async () => {
  await draw({ project: "p1" });
  await type(one<HTMLInputElement>("searchbox", "Find"), "zebra");
  expect(one("status", "").textContent).toBe("No matches.");
});

test("a search shows it is looking until it answers, and one that failed says why, not that nothing matched", async () => {
  await draw({ project: "p1" });
  const answer = hold("search");
  await type(one<HTMLInputElement>("searchbox", "Find"), "zebra");
  expect(one("status", "").textContent).toBe("Looking…");
  await answer();
  expect(one("status", "").textContent).toBe("No matches.");
  refusing.add("search");
  await type(one<HTMLInputElement>("searchbox", "Find"), "zebras");
  expect(sidebar().textContent).toContain(REFUSED);
  expect(sidebar().textContent).not.toContain("No matches.");
});

test("a search that found more than it shows says so, and how to narrow it", async () => {
  found.push({
    project: "p1",
    chat: "h1",
    lines: [{ author: "Claude", text: `The ${MATCH_START}deposit${MATCH_END} was paid` }],
  });
  await draw();
  await type(one<HTMLInputElement>("searchbox", "Find"), "deposit");
  expect(sidebar().textContent).not.toContain("add a word");
  finding.more = true;
  await type(one<HTMLInputElement>("searchbox", "Find"), "deposits");
  expect(all("status", "").map((each) => each.textContent)).toContain(
    "Only the newest ten that said it: add a word to narrow.",
  );
});

// Fails if a letter most names hold draws every one of them, or the ones left
// out are those the person would look for first.
test("a search many chats' names hold draws fifty: those pinned, then the newest, and says how to narrow it", async () => {
  const drafts = Array.from({ length: 60 }, (_, at) =>
    chatOf(`d${at}`, `Draft ${at}`, at, {
      ...(at === 0 ? { kept: { as: "pinned" as const, at: 1 } } : {}),
      ...(at === 59 ? { kept: { as: "archived" as const, at: 99 } } : {}),
    }),
  );
  const names = () => under("Found").map((each) => each.replace(" Apartment", ""));
  const hints = () => all("status", "", sidebar()).map((each) => each.textContent);
  const most = "Only the newest ten that said it: add a word to narrow.";
  // The search answers the newest by title too, the archived one left out among them.
  for (const { id } of drafts.slice(50).reverse())
    found.push({ project: "p1", chat: id, lines: [{ text: "Draft" }] });
  finding.more = true;
  const shown = (conversations: typeof drafts) =>
    draw(
      { find: "draft" },
      { store: { ...store, conversations: [...store.conversations, ...conversations] } },
    );
  await shown(drafts);
  // In the order they're always listed: the pinned one, though the oldest, and the newest at rest.
  expect(names()).toEqual(["Draft 0", ...drafts.slice(10, 59).map(({ name }) => name)]);
  expect(hints()).toEqual(["Only 50 of the 60 chats named so: add a word to narrow.", most]);
  // Fifty and fewer are all there, as they were.
  await shown(drafts.slice(10));
  expect(names()).toEqual(drafts.slice(10).map(({ name }) => name));
  expect(hints()).toEqual([most]);
});

test("a chat found by its title and journal lines appears once", async () => {
  found.push(
    { project: "p1", chat: "h1", lines: [{ text: "Kitchen costs" }] },
    { project: "p1", chat: "h1", lines: [{ text: "Kitchen costs again" }] },
  );
  await draw();
  await type(one<HTMLInputElement>("searchbox", "Find"), "kitchen");
  expect(under("Found")).toEqual(["Kitchen budget Apartment"]);
});

test("opened again to find other words, the same window finds those, and the person's own search stays theirs until then", async () => {
  await draw({ find: "kitchen" });
  const field = () => one<HTMLInputElement>("searchbox", "Find");
  await type(field(), "lease");
  // The window's state changes: what the person wrote stays.
  await draw({}, { store: { ...store } });
  expect(field().value).toBe("lease");
  await go({ find: "garden" });
  expect(field().value).toBe("garden");
  expect(under("Found")).toEqual(["Garden"]);
});

/** The store with the chat Kitchen budget kept as `as`, as another window or a save lands. */
const kitchenKept = (as: "pinned" | "archived" | undefined): Store => ({
  ...store,
  conversations: store.conversations.map((each) =>
    each.id === "h1" && each.kind === "chat" ? { ...each, kept: as && { as, at: 9 } } : each,
  ),
});
/** The keyboard put down: on no control, as when the person clicked away. */
const putDown = () => (document.activeElement as HTMLElement | null)?.blur();

test("a row whose move was refused isn't followed when another window moves it later", async () => {
  refusingOnce.add("keep");
  await draw({ project: "p1" });
  await click(rowOptions("chat", "Kitchen budget"));
  await click(one("menuitem", "Archive"));
  putDown();
  await draw({ project: "p1" }, { store: kitchenKept("archived") });
  expect(document.activeElement).toBe(document.body);
});

test("a row the keyboard followed once isn't followed again as another window moves it back and forth", async () => {
  await draw({ project: "p1" });
  await click(rowOptions("chat", "Kitchen budget"));
  await click(one("menuitem", "Archive"));
  await draw({ project: "p1" }, { store: kitchenKept("archived") });
  expect(document.activeElement).toBe(button("Archived 1 Paused"));
  putDown();
  await draw({ project: "p1" }, { store: kitchenKept(undefined) });
  await draw({ project: "p1" }, { store: kitchenKept("archived") });
  expect(document.activeElement).toBe(document.body);
});

test("the keyboard follows a row to where its latest choice lands, though an earlier one of its was refused", async () => {
  await draw({ project: "p1" });
  const answer = hold("keep");
  refusingOnce.add("keep");
  await click(rowOptions("chat", "Kitchen budget"));
  await click(one("menuitem", "Pin"));
  await click(rowOptions("chat", "Kitchen budget"));
  await click(one("menuitem", "Archive"));
  await answer();
  expect(requested.filter(([name]) => name === "keep")).toHaveLength(2);
  await draw(
    { project: "p1" },
    {
      store: {
        ...store,
        conversations: store.conversations.map((each) =>
          each.id === "h1" && each.kind === "chat"
            ? { ...each, kept: { as: "archived" as const, at: 9 } }
            : each,
        ),
      },
    },
  );
  expect(document.activeElement).toBe(button("Archived 1 Paused"));
  // The refused Pin still says why.
  expect(one("region", "Apartment", sidebar()).textContent).toContain(REFUSED);
});

test("picking a project, chat, search result or new chat closes a sidebar drawer", async () => {
  found.push({ project: "p1", chat: "h1", lines: [{ text: "Deposit paid" }] });
  await draw({});
  await click(button("Apartment Paused"));
  expect(picks()).toBe(1);
  await click(button("Kitchen budget Paused"));
  expect(picks()).toBe(2);
  await type(one<HTMLInputElement>("searchbox", "Find"), "deposit");
  await click(all("button", undefined, one("list", "Found"))[0] as HTMLElement);
  expect(picks()).toBe(3);
  await type(one<HTMLInputElement>("searchbox", "Find"), "");
  await click(button("New chat in Apartment"));
  expect(picks()).toBe(4);
});

test("a New chat refused leaves a sidebar drawer open and says why in the sidebar", async () => {
  refusingOnce.add("startChat");
  await draw({});
  await click(button("New chat in Garden"));
  expect(picks()).toBe(0);
  expect(sidebar().textContent).toContain(REFUSED);
  // Made, the chat opens and the drawer goes.
  await click(button("New chat in Garden"));
  expect(picks()).toBe(1);
  expect(sidebar().textContent).not.toContain(REFUSED);
});

test.each(["contextmenu", "ContextMenu", "F10"])(
  "project and chat actions open on their rows with %s",
  async (way) => {
    await draw({ project: "p1" });
    for (const title of ["Apartment Paused", "Kitchen budget Paused"]) {
      const target = all("button", undefined, sidebar()).find((each) =>
        nameOf(each).startsWith(title.split(" Paused")[0] ?? title),
      ) as HTMLButtonElement;
      await click(target);
      await act(() => {
        target.focus();
        target.dispatchEvent(
          way === "contextmenu"
            ? new MouseEvent(way, { bubbles: true, cancelable: true, clientX: 40, clientY: 80 })
            : new KeyboardEvent("keydown", {
                key: way,
                shiftKey: way === "F10",
                bubbles: true,
                cancelable: true,
              }),
        );
      });
      expect(all("menu")).toHaveLength(1);
      expect(menuitems()).toContain("Generate name");
      await press(document.activeElement ?? target, "Escape");
      expect(all("menu")).toHaveLength(0);
    }
  },
);
