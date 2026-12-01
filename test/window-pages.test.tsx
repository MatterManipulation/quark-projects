// @vitest-environment jsdom
import type { QuarkClient } from "@matter/sdk/window";
import { act } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { agentHue, markPath } from "../ui/marks.js";
import type { Shown } from "../ui/ProjectsWindow.js";
import {
  again,
  all,
  atRest,
  button,
  click,
  conversation,
  draw,
  go,
  handed,
  hold,
  live,
  markIn,
  named,
  nameOf,
  one,
  press,
  REFUSED,
  reads,
  refusing,
  refusingOnce,
  region,
  requested,
  rows,
  sidebar,
  store,
  type,
  Window,
} from "./window-harness.js";

test("an empty project's page says who the person talks to there and what it works with", async () => {
  await draw({ project: "p1" });
  expect(renderToStaticMarkup(handed("mp1").empty)).toContain(
    "Reader works in apartment, with this project&#x27;s instructions and files.",
  );
});

test("a chat is a conversation of the person's own: they write in it, rename it, continue it, and delete it", async () => {
  await draw({ project: "p1" });
  await click(button("Kitchen budget Paused"));
  // Its own journal, the main agent at work in it, its answers signed with its mark.
  expect(handed("chath1").agent).toMatchObject({
    key: "chath1",
    name: "Claude",
    color: agentHue("mp1"),
  });
  expect(markIn(region("Conversation chath1"))).toBe(markPath("mp1"));
  expect(handed("chath1").closed).toBeUndefined();
  await click(button("Continue"));
  await click(button("Rename chat"));
  const title = one<HTMLInputElement>("textbox", "Chat title");
  await type(title, "Kitchen");
  await act(async () => {
    title.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await click(button("Delete chat"));
  expect(one("dialog").textContent).toBe("Delete chat “Kitchen budget”?CancelDelete");
  await click(button("Delete"));
  expect(reads).toContainEqual(["openConversation", { conversation: "h1" }]);
  expect(requested).toEqual([
    ["continue", { conversation: "h1" }],
    ["renameChat", { chat: "h1", title: "Kitchen" }],
    ["deleteChat", { chat: "h1" }],
  ]);
});

test("a chat at work offers Delete, its dialog naming what works, which deleting stops", async () => {
  await draw(
    { chat: "h1" },
    {
      value: {
        ...live,
        agents: { ...live.agents, chath1: { status: { ...atRest, settled: false } } },
      },
    },
  );
  await click(button("Delete chat"));
  expect(one("dialog").textContent).toContain("Stops what it's working on.");
  await click(button("Delete"));
  expect(requested).toEqual([["deleteChat", { chat: "h1" }]]);
});

test("a new chat is asked of the project whose New chat the person pressed, and the chat it answers opens", async () => {
  await draw({ project: "p2" });
  await click(button("New chat in Apartment"));
  expect(requested).toEqual([["startChat", { project: "p1" }]]);
  expect(reads).toContainEqual(["openConversation", { conversation: "h1" }]);
  expect(handed("chath1")).toBeTruthy();
});

test("while a new chat is being made, no project offers another until it opens", async () => {
  await draw({ project: "p2" });
  const answer = hold("startChat");
  await click(button("New chat in Apartment"));
  expect(button("New chat in Apartment").disabled).toBe(true);
  expect(button("New chat in Garden").disabled).toBe(true);
  expect(button("New chat").disabled).toBe(true);
  await answer();
  expect(button("New chat in Garden").disabled).toBe(false);
  expect(handed("chath1")).toBeTruthy();
});

test("the sidebar's head starts a chat in the project the person is in, and offers none while they are in none", async () => {
  await draw({}, { store: { ...store, projects: [], conversations: [] } });
  expect(all("button", "New project", sidebar())).toHaveLength(1);
  expect(all("button", "New chat", sidebar())).toEqual([]);
  await draw({ project: "p2" });
  await click(button("New chat", sidebar()));
  expect(requested).toEqual([["startChat", { project: "p2" }]]);
});

test("a chat that went, deleted from its own page, leaves this window in its project, its rail still there, whatever another window shows", async () => {
  const client = {} as QuarkClient;
  const windows = (
    <>
      <Window params={{ chat: "h1" }} client={client} />
      <Window params={{ project: "p2" }} client={client} />
    </>
  );
  const firstRows = () => {
    const [first] = all("navigation", "Projects");
    return all("button", undefined, one("region", "Apartment", first)).map(nameOf);
  };
  await draw({}, { page: "going", shown: windows });
  expect(firstRows()).toContain("Kitchen budget Paused");
  await draw(
    {},
    {
      page: "going",
      shown: windows,
      store: {
        ...store,
        conversations: store.conversations.filter((each) => each.id !== "h1"),
      },
    },
  );
  // The window that showed it goes to its project's main conversation.
  expect(document.body.textContent).not.toContain("This chat was deleted.");
  expect(region("Conversation mp1")).toBeTruthy();
  expect(firstRows()).not.toContain("Kitchen budget Paused");
});

test("a window that shows nothing opens the project this page last showed, else the newest; one whose project went says so", async () => {
  await draw({}, { page: "remembering" });
  expect(region("Conversation mp2")).toBeTruthy();
  await click(button("Apartment Paused"));
  const reopen = async (params: Shown) => {
    await again();
    await draw(params, { page: "remembering" });
  };
  await reopen({});
  expect(region("Conversation mp1")).toBeTruthy();
  await reopen({ project: "gone" });
  expect(conversation.handed.size).toBe(0);
  expect(one("status").textContent).toBe("This project was deleted.");
});

test("a project that went while the window showed it opens the newest one left", async () => {
  await draw({ project: "p1" });
  await draw(
    { project: "p1" },
    {
      store: {
        ...store,
        projects: store.projects.filter((each) => each.id !== "p1"),
        conversations: store.conversations.filter((each) => each.project !== "p1"),
      },
    },
  );
  expect(all("status").map((each) => each.textContent)).not.toContain("This project was deleted.");
  expect(region("Conversation mp2")).toBeTruthy();
});

test("a chat deleted from its own page leaves the window in its project's main conversation, whichever comes first, its going or the call's answer", async () => {
  const without = {
    ...store,
    conversations: store.conversations.filter((each) => each.id !== "h1"),
  };
  await draw({ chat: "h1" });
  const answer = hold("deleteChat");
  await click(button("Delete chat"));
  await click(button("Delete"));
  // Its going reaches the window before the call's answer does.
  await draw({ chat: "h1" }, { store: without });
  expect(region("Conversation mp1")).toBeTruthy();
  await answer();
  expect(region("Conversation mp1")).toBeTruthy();
  expect(document.body.textContent).not.toContain("This chat was deleted.");
});

test("a link to a chat this window never showed, that is gone, says it was deleted", async () => {
  await draw({ chat: "gone" });
  expect(one("status").textContent).toBe("This chat was deleted.");
});

test("the window is named after the project it is in, for Matter's tab and title bar, a chat's own page too", async () => {
  await draw({ project: "p1" });
  expect(named.at(-1)).toBe("Apartment");
  await click(button("Kitchen budget Paused"));
  expect(named.at(-1)).toBe("Apartment");
  await go({ project: "p2" });
  expect(named.at(-1)).toBe("Garden");
});

test("a paused main conversation offers Continue, and one Projects couldn't give its messages offers Try again", async () => {
  await draw(
    { project: "p2" },
    {
      value: {
        ...live,
        agents: { ...live.agents, mp2: { problem: { message: "The journal can't be written." } } },
      },
    },
  );
  const notices = region("Conversation mp2");
  expect(notices.textContent).toContain("The journal can't be written.");
  expect(one("status", undefined, notices).textContent).toContain(
    "Paused after 100 messages from agents since you last wrote.",
  );
  await click(button("Continue"));
  await click(button("Try again"));
  expect(requested).toEqual([
    ["continue", { conversation: "c2" }],
    ["retry", { conversation: "c2" }],
  ]);
});

test("a failed Try again stays beside its chat conversation", async () => {
  refusing.add("retry");
  const stuck = { problem: { message: "Full" } };
  await draw({ chat: "h1" }, { value: { ...live, agents: { ...live.agents, chath1: stuck } } });
  await click(button("Try again"));
  expect(region("Conversation chath1").textContent).toContain(REFUSED);
  expect(requested).toEqual([["retry", { conversation: "h1" }]]);
});

test("a chat signs by the engine it runs on now", async () => {
  await draw(
    { chat: "h1" },
    {
      value: {
        ...live,
        agents: { ...live.agents, chath1: { status: { ...atRest, engine: "codex" } } },
      },
    },
  );
  expect(handed("chath1").agent.name).toBe("Codex");
});

test("an agent Matter could not open again offers Try again in its conversation", async () => {
  const failure = { code: "AGENT_REOPEN_FAILED", message: "Its session is gone." };
  await draw(
    { chat: "h1" },
    { value: { ...live, agents: { ...live.agents, chath1: { status: { ...atRest, failure } } } } },
  );
  expect(rows("Apartment")).toContain("Kitchen budget Its session is gone.");
  await click(button("Try again"));
  expect(requested).toEqual([["retry", { conversation: "h1" }]]);
});

/** Renames the title on its page, from the name the page shows, in its field. */
const retitle = async (from: string, to: string) => {
  await click(button("Rename chat"));
  expect(one<HTMLInputElement>("textbox", "Chat title").value).toBe(from);
  await type(one<HTMLInputElement>("textbox", "Chat title"), to);
  await press(one("textbox", "Chat title"), "Enter");
};
const renames = () => requested.filter(([name]) => name === "renameChat");

test("a chat title keeps the newest name as successive saves land", async () => {
  const titled = (name: string) => ({
    ...store,
    conversations: store.conversations.map((each) => (each.id === "h1" ? { ...each, name } : each)),
  });
  const title = async () => {
    await click(button("Rename chat"));
    const shown = one<HTMLInputElement>("textbox", "Chat title").value;
    await press(one("textbox", "Chat title"), "Escape");
    return shown;
  };
  await draw({ chat: "h1" });
  const first = hold("renameChat");
  await retitle("Kitchen budget", "Check");
  const second = hold("renameChat");
  await retitle("Check", "Lease");
  expect(await title()).toBe("Lease");
  await first();
  await draw({ chat: "h1" }, { store: titled("Check") });
  expect(await title()).toBe("Lease");
  await second();
  await draw({ chat: "h1" }, { store: titled("Lease") });
  expect(await title()).toBe("Lease");
  expect(renames()).toEqual([
    ["renameChat", { chat: "h1", title: "Check" }],
    ["renameChat", { chat: "h1", title: "Lease" }],
  ]);
});

test("a name still waiting its turn when the person leaves the page isn't asked for", async () => {
  await draw({ chat: "h1" });
  const answer = hold("renameChat");
  await retitle("Kitchen budget", "Check");
  await retitle("Check", "Lease");
  await go({ project: "p1" });
  await answer();
  expect(renames()).toEqual([["renameChat", { chat: "h1", title: "Check" }]]);
});

test("a title renamed back while its new name is saving goes back", async () => {
  await draw({ chat: "h1" });
  const answer = hold("renameChat");
  await retitle("Kitchen budget", "Check");
  await retitle("Check", "Kitchen budget");
  await click(button("Rename chat"));
  expect(one<HTMLInputElement>("textbox", "Chat title").value).toBe("Kitchen budget");
  await press(one("textbox", "Chat title"), "Escape");
  await answer();
  expect(renames()).toEqual([
    ["renameChat", { chat: "h1", title: "Check" }],
    ["renameChat", { chat: "h1", title: "Kitchen budget" }],
  ]);
});

test("a name asked for again stays shown while it is on its way, when the same name asked earlier lands", async () => {
  await draw({ chat: "h1" });
  const first = hold("renameChat");
  await retitle("Kitchen budget", "Check");
  await retitle("Check", "Lease");
  await retitle("Lease", "Check");
  // The first Check lands; Lease and the last Check still wait.
  const rest = hold("renameChat");
  await first();
  await click(button("Rename chat"));
  expect(one<HTMLInputElement>("textbox", "Chat title").value).toBe("Check");
  await press(one("textbox", "Chat title"), "Escape");
  await rest();
  expect(renames().map(([, input]) => (input as { title: string }).title)).toEqual([
    "Check",
    "Lease",
    "Check",
  ]);
});

test("a title's Enter and Escape leave the keyboard on the name", async () => {
  await draw({ chat: "h1" });
  const answer = hold("renameChat");
  await retitle("Kitchen budget", "Check");
  expect(document.activeElement).toBe(button("Rename chat"));
  await click(button("Rename chat"));
  await press(one("textbox", "Chat title"), "Escape");
  expect(document.activeElement).toBe(button("Rename chat"));
  await answer();
});

test("a Continue that failed says so only while the conversation is still paused", async () => {
  await draw({ project: "p2" });
  refusingOnce.add("continue");
  await click(button("Continue"));
  expect(region("Conversation mp2").textContent).toContain(REFUSED);
  // Another window's Continue went through.
  await draw(
    { project: "p2" },
    {
      store: {
        ...store,
        conversations: store.conversations.map((each) =>
          each.id === "c2" ? { ...each, paused: false } : each,
        ),
      },
    },
  );
  expect(region("Conversation mp2").textContent).not.toContain(REFUSED);
});

test("a chat that could not open says why on its page with Try again", async () => {
  refusing.add("openConversation");
  await draw({ chat: "h1" });
  expect(region("Kitchen budget").textContent).toContain(REFUSED);
  refusing.clear();
  await click(button("Try again", region("Kitchen budget")));
  expect(region("Kitchen budget").textContent).not.toContain(REFUSED);
  expect(reads).toEqual([
    ["openConversation", { conversation: "h1" }],
    ["openConversation", { conversation: "h1" }],
  ]);
});

test("why an agent couldn't open is said once, where the agent says it of itself, and not again once Try again cured it", async () => {
  refusing.add("openConversation");
  await draw(
    { chat: "h1" },
    {
      value: {
        ...live,
        agents: {
          ...live.agents,
          chath1: { problem: { code: "PROJECTS_WRITE_FAILED", message: REFUSED } },
        },
      },
    },
  );
  expect(region("Kitchen budget").textContent?.split(REFUSED)).toHaveLength(2);
  expect(all("button", "Try again", region("Kitchen budget"))).toHaveLength(1);
  // Try again cures it: the agent's trouble goes, and the page's open, read again, with it.
  refusing.clear();
  await click(button("Try again", region("Kitchen budget")));
  await draw({ chat: "h1" }, { value: live });
  expect(region("Kitchen budget").textContent).not.toContain(REFUSED);
  expect(all("button", "Try again", region("Kitchen budget"))).toEqual([]);
});

test("a chat's page, and a project's, has Projects open its agent for Matter to draw", async () => {
  await draw({ chat: "h1" });
  expect(reads).toContainEqual(["openConversation", { conversation: "h1" }]);
  await again();
  await draw({ project: "p1" });
  expect(reads).toContainEqual(["openConversation", { conversation: "c1" }]);
});

test.each([
  { shown: { project: "p1" }, edit: "Edit project", heading: "" },
  { shown: { chat: "h1" }, edit: "Rename chat", heading: "Kitchen budget" },
])(
  "a chat's page heads itself with its title, which renames it; a project's has none ($edit)",
  async ({ shown, edit, heading }) => {
    await draw(shown);
    // A project's Edit is an icon in the frame; a title is its own rename.
    expect(button(edit).textContent).toBe(heading);
  },
);

test("a chat whose deletion was refused stays on its page with Delete available", async () => {
  refusing.add("deleteChat");
  await draw({ chat: "h1" });
  await click(button("Delete chat"));
  await click(button("Delete"));
  expect(region("Kitchen budget").textContent).toContain(REFUSED);
  expect(button("Delete chat").disabled).toBe(false);
  expect(handed("chath1").closed).toBeUndefined();
});

test("a chat title keeps Enter, leaves Escape and shows a refused rename", async () => {
  await draw({ chat: "h1" });
  await click(button("Rename chat"));
  await press(one("textbox", "Chat title"), "Enter");
  expect(renames()).toEqual([]);
  refusing.add("renameChat");
  await retitle("Kitchen budget", " Kitchen ");
  expect(region("Kitchen budget").textContent).toContain(REFUSED);
  await click(button("Rename chat"));
  await type(one<HTMLInputElement>("textbox", "Chat title"), "Put away");
  await press(one("textbox", "Chat title"), "Escape");
  expect(renames()).toEqual([["renameChat", { chat: "h1", title: "Kitchen" }]]);
  await click(button("Rename chat"));
  await type(one<HTMLInputElement>("textbox", "Chat title"), "Lease");
  await act(async () => {
    one("textbox", "Chat title").dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  expect(renames()).toEqual([
    ["renameChat", { chat: "h1", title: "Kitchen" }],
    ["renameChat", { chat: "h1", title: "Lease" }],
  ]);
});
