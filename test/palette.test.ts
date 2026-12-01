import type { Palette } from "@matter/sdk/backend";

type PaletteEntry = Parameters<typeof Palette.publish>[0][number];

import { expect, it } from "vitest";
import type { Conversation, Project, Store } from "../src/model.js";
import { paletteOf } from "../src/palette.js";

const project = (id: string, name: string, position: number, section: string | null = null) =>
  ({
    id,
    name,
    folder: `/work/${id}`,
    instructions: "",
    conversation: `m${id}`,
    items: [],
    gluons: [],
    section,
    position,
  }) satisfies Project;
const main = (id: string, name: string): Conversation => ({
  kind: "main",
  id: `m${id}`,
  project: id,
  key: `mp${id}`,
  name,
  engine: "claude",
  at: 0,
  paused: false,
});
const chat = (id: string, of: string, at: number, more: object = {}): Conversation => ({
  kind: "chat",
  id,
  project: of,
  key: `chat${id}`,
  name: `Chat ${id}`,
  engine: "claude",
  at,
  paused: false,
  titled: true,
  ...more,
});
const store: Store = {
  projects: [project("p1", "Apartment", 1, "s1"), project("p2", "Garden", 0)],
  sections: [{ id: "s1", name: "Home" }],
  conversations: [
    main("p1", "Reader"),
    main("p2", "Gardener"),
    chat("h1", "p1", 5),
    chat("h2", "p1", 6, { kept: { as: "archived", at: 9 } }),
    chat("h3", "p1", 4, { kept: { as: "pinned", at: 1 } }),
  ],
};
const ids = (entries: readonly PaletteEntry[]) => entries.map((entry) => entry.id);

it("lists each project in the sidebar's order, then what each one's rail shows, in its order, each opening where the window shows it", () => {
  const entries = paletteOf(store);
  expect(ids(entries)).toEqual(["project:p2", "project:p1", "chat:h3", "chat:h1"]);
  expect(entries[1]).toEqual({
    id: "project:p1",
    title: "Apartment",
    kind: "Project",
    detail: "/work/p1",
    keywords: ["Reader", "Home"],
    target: { kind: "place", view: "projects", params: { project: "p1" } },
  });
  expect(entries[2]).toEqual({
    id: "chat:h3",
    title: "Chat h3",
    kind: "Chat",
    detail: "Apartment",
    target: { kind: "place", view: "projects", params: { chat: "h3" } },
  });
});
