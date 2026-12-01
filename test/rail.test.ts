import { expect, it } from "vitest";
import type { Chat, Kept } from "../src/model.js";
import { railOf } from "../src/rail.js";

const chat = (id: string, at: number, kept?: Kept): Chat => ({
  kind: "chat",
  id,
  project: "p1",
  key: `chat${id}`,
  name: id,
  engine: "claude",
  at,
  paused: false,
  titled: true,
  ...(kept ? { kept } : {}),
});
it("orders pinned chats by their pin time, active chats newest first and archived chats by archive time", () => {
  const rail = railOf([
    chat("old", 1),
    chat("new", 5),
    chat("firstpin", 9, { as: "pinned", at: 10 }),
    chat("lastpin", 0, { as: "pinned", at: 20 }),
    chat("oldarchive", 8, { as: "archived", at: 30 }),
    chat("newarchive", 2, { as: "archived", at: 40 }),
  ]);
  expect(rail.rows.map(({ chat }) => chat.id)).toEqual(["firstpin", "lastpin", "new", "old"]);
  expect(rail.archived.map(({ chat }) => chat.id)).toEqual(["newarchive", "oldarchive"]);
});
it("has no archive line to fill for an empty project", () => {
  expect(railOf([])).toEqual({ rows: [], archived: [] });
});
