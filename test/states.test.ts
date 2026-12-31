import { expect, it } from "vitest";
import type { AgentStatus } from "../src/journals.js";
import {
  conversationGlance,
  conversationStanding,
  glanceOf,
  lookedNext,
  needsYou,
  projectGlance,
  projectStanding,
  standsAs,
} from "../src/states.js";

const atRest: AgentStatus = {
  engine: "claude",
  settled: true,
};
/** It stands as Matter says, at work with `standing` (none at rest). */
const stands = (
  standing: NonNullable<AgentStatus["standing"]>,
  more: Partial<AgentStatus> = {},
) => ({
  status: { ...atRest, standing, settled: false, ...more },
});

it("says how a conversation stands: failed first, then what waits on the person, a pause, then Matter's word, else at rest", () => {
  const resting = { paused: false };
  expect(conversationStanding(resting, undefined)).toBe("idle");
  expect(conversationStanding(resting, { status: atRest })).toBe("idle");
  // Unsettled, Matter not yet saying how: it works.
  expect(conversationStanding(resting, { status: { ...atRest, settled: false } })).toBe("working");
  for (const standing of [
    "approval",
    "input",
    "setup",
    "working",
    "connecting",
    "waiting",
  ] as const)
    expect(conversationStanding(resting, stands(standing))).toBe(standing);
  // Waiting for Continue needs the person over its agent's work, after what Matter says waits on them.
  expect(conversationStanding({ paused: true }, stands("waiting"))).toBe("paused");
  expect(conversationStanding({ paused: true }, stands("input"))).toBe("input");
  // What can't go on says so first, even paused or asking.
  expect(conversationStanding({ paused: true }, { problem: { message: "Busy" } })).toBe("failed");
  expect(conversationStanding(resting, stands("failed"))).toBe("failed");
  expect(conversationStanding(resting, stands("approval", { failure: { message: "Gone" } }))).toBe(
    "failed",
  );
});

it("tells an agent whether a conversation waits on the person or on its own work", () => {
  const resting = { paused: false };
  expect(standsAs(resting, { status: atRest })).toBeUndefined();
  expect(standsAs(resting, stands("working"))).toBe("working");
  expect(standsAs(resting, stands("waiting"))).toBe("waiting on its own subagents or tasks");
  expect(standsAs(resting, stands("plan"))).toBe("plan ready");
  expect(standsAs(resting, stands("approval"))).toBe("needs the person: pending approval");
  expect(standsAs(resting, { problem: { message: "Gone", guidance: "Try again" } })).toBe(
    "needs the person: failed. Gone · Try again",
  );
});

it("says how a whole project stands from every conversation, the one that matters most", () => {
  const conversations = [
    { key: "main", paused: false },
    { key: "chat", paused: false },
  ];
  expect(projectStanding(conversations, {})).toBe("idle");
  expect(projectStanding(conversations, { chat: stands("waiting") })).toBe("waiting");
  expect(projectStanding(conversations, { main: stands("waiting"), chat: stands("working") })).toBe(
    "working",
  );
  expect(
    projectStanding(conversations, { main: stands("working"), chat: stands("approval") }),
  ).toBe("approval");
  expect(
    projectStanding(conversations, {
      main: stands("approval"),
      chat: { problem: { message: "Full" } },
    }),
  ).toBe("failed");
  expect(projectStanding([{ key: "main", paused: true }], {})).toBe("paused");
  expect(
    (
      [
        "failed",
        "approval",
        "input",
        "setup",
        "paused",
        "working",
        "waiting",
        "plan",
        "idle",
      ] as const
    ).filter(needsYou),
  ).toEqual(["failed", "approval", "input", "setup", "paused"]);
});

it("describes the main agent's standing in Matter's words and any chat that needs the person", () => {
  const project = { name: "House" };
  const main = { key: "main", name: "Planner", paused: false };
  const conversations = [main, { key: "chat", paused: false }];
  expect(projectGlance(project, main, conversations, {})).toEqual({
    title: "House",
    needsYou: false,
  });
  expect(projectGlance(project, main, conversations, { main: stands("waiting") })).toEqual({
    title: "House",
    status: "Planner: Waiting",
    needsYou: false,
  });
  expect(
    projectGlance(project, main, conversations, {
      main: stands("approval"),
      chat: stands("input"),
    }),
  ).toEqual({
    title: "House",
    status: "Planner: Pending approval, 1 more chat needs you",
    needsYou: true,
  });
});

it("says at a glance how a conversation stands, since when, and a finish the person hasn't looked at", () => {
  const resting = { paused: false };
  const failedTurn = (cause?: string) => ({
    status: {
      ...atRest,
      since: 50,
      ended: { outcome: "failed" as const, ...(cause ? { cause } : {}) },
    },
  });
  // A failed last turn can't go on: it says why in the cause's words, else that it failed.
  expect(conversationGlance(resting, failedTurn("usageLimit"), 0)).toEqual({
    kind: "failed",
    words: "Limit reached · Choose another model, or try again later",
  });
  expect(conversationGlance(resting, failedTurn("toolsRefused"), 0)).toEqual({
    kind: "failed",
    words: "Tools refused · Choose another agent",
  });
  expect(conversationGlance(resting, failedTurn("somethingNew"), 0)).toEqual({
    kind: "failed",
    words: "Didn't finish · Open it to see why",
  });
  // What Projects or Matter said failed is its words, with what to do.
  expect(
    conversationGlance(resting, { problem: { message: "Full", guidance: "Delete a chat" } }, 0),
  ).toEqual({ kind: "failed", words: "Full · Delete a chat" });
  // A turn started since is work again; waiting on its own work, since it began to.
  expect(conversationGlance(resting, stands("working", { since: 60 }), 0)).toEqual({
    kind: "working",
    since: 60,
  });
  expect(conversationGlance(resting, stands("waiting", { since: 65 }), 0)).toEqual({
    kind: "waiting",
    since: 65,
  });
  // Waiting for Continue says no time: nothing says since when.
  expect(
    conversationGlance({ paused: true }, { status: { ...atRest, since: 70 } }, undefined),
  ).toEqual({ kind: "paused" });
  // Finished after the person last looked: news; before, or never looked at, at rest.
  const done = { status: { ...atRest, since: 80, ended: { outcome: "completed" as const } } };
  expect(conversationGlance(resting, done, 79)).toEqual({ kind: "done", since: 80 });
  expect(conversationGlance(resting, done, 80)).toEqual({ kind: "idle" });
  expect(conversationGlance(resting, done, undefined)).toEqual({ kind: "idle" });
});

it("says of several conversations the one that matters most, and of those alike the longest standing", () => {
  expect(
    glanceOf([
      { kind: "waiting", since: 2 },
      { kind: "working", since: 5 },
      { kind: "approval", since: 9 },
      { kind: "approval", since: 3 },
      { kind: "done", since: 1 },
    ]),
  ).toEqual({ kind: "approval", since: 3 });
  expect(
    glanceOf([
      { kind: "waiting", since: 2 },
      { kind: "working", since: 5 },
    ]),
  ).toEqual({ kind: "working", since: 5 });
  expect(glanceOf([{ kind: "idle" }, { kind: "failed", words: "Failed" }])).toEqual({
    kind: "failed",
    words: "Failed",
  });
  expect(glanceOf([])).toEqual({ kind: "idle" });
});

it("keeps what the person has looked at: what it first hears of as it stands then, the one on screen up to what it says", () => {
  const settled = (since: number) => ({ status: { ...atRest, since } });
  const first = lookedNext(
    {},
    { a: settled(10), b: { status: { ...atRest, settled: false, since: 20 } } },
    undefined,
    100,
  );
  // At rest, its last finish is no news; at work, the finish to come will be.
  expect(first).toEqual({ a: 10, b: 100 });
  // Nothing new: the same record, so the window draws nothing again.
  expect(lookedNext(first, { a: settled(10) }, undefined, 200)).toBe(first);
  // A finish later than looked, until the person shows it.
  expect(lookedNext(first, { b: settled(150) }, undefined, 200)).toBe(first);
  expect(lookedNext(first, { b: settled(150) }, "b", 200)).toEqual({ a: 10, b: 150 });
});
