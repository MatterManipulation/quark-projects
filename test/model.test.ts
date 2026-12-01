import * as Schema from "effect/Schema";
import { expect, it } from "vitest";
import {
  agentNameSchema,
  chatGoes,
  conversationRefSchema,
  given,
  gluonsSchema,
  instructionsSchema,
  itemSchema,
  projectGoes,
  projectNameSchema,
  storeSchema,
  titleOf,
  titleSchema,
} from "../src/model.js";

const decode = <S extends Schema.ConstraintDecoder<unknown>>(schema: S, value: unknown) =>
  Schema.decodeUnknownSync(schema, { onExcessProperty: "error" })(value);

it("keeps names with supplementary Unicode characters within the code point limit", () => {
  const name = "🌱".repeat(64);
  expect(decode(agentNameSchema, name)).toBe(name);
  expect(() => decode(agentNameSchema, `${name}a`)).toThrow();
  // Kept trimmed; given, trimmed as they are read, as an agent's or the person's words come.
  expect(() => decode(agentNameSchema, " Name ")).toThrow();
  expect(decode(given(agentNameSchema, 64), " Name ")).toBe("Name");
  expect(decode(given(titleSchema, 64), "\tRead the lease \n")).toBe("Read the lease");
  for (const name of ["", "   ", "One\nTwo", "One\rTwo", "One\u2028Two"])
    expect(() => decode(given(agentNameSchema, 64), name)).toThrow();
  for (const name of ["One\tTwo", "One\u007fTwo"])
    expect(() => decode(projectNameSchema, name)).toThrow();
});

it("says in the schema a caller reads how long a given text may be", () => {
  expect(Schema.toJsonSchemaDocument(given(agentNameSchema, 64)).schema).toEqual({
    type: "string",
    minLength: 1,
    maxLength: 64,
  });
  expect(
    Schema.toJsonSchemaDocument(given(instructionsSchema, 8_000, { empty: true })).schema,
  ).toEqual({ type: "string", maxLength: 8_000 });
  // Held to it as sent: Matter checks a call against that schema before Projects reads it.
  expect(() => decode(given(agentNameSchema, 64), `${"n".repeat(64)} `)).toThrow();
});

it("keeps files and HTTP links distinct and refuses fields from another variant", () => {
  expect(decode(itemSchema, { kind: "file", path: "/work/notes" })).toEqual({
    kind: "file",
    path: "/work/notes",
  });
  expect(decode(itemSchema, { kind: "link", url: "https://example.com" })).toEqual({
    kind: "link",
    url: "https://example.com",
  });
  for (const value of [
    { kind: "link", url: "file:///work/notes" },
    { kind: "link", url: "not a URL" },
    { kind: "file", path: "/work/notes", url: "https://example.com" },
  ])
    expect(() => decode(itemSchema, value)).toThrow();
});

it.each([
  "/work/project/files/brief.txt",
  "C:\\work\\project\\files\\brief.txt",
  "\\\\server\\work\\brief.txt",
])("shows an untitled file's name from its stored path: %s", (path) => {
  expect(titleOf(decode(itemSchema, { kind: "file", path }))).toBe("brief.txt");
});

it("keeps an item's given title and an untitled link's address", () => {
  const path = "/work/project/files/brief.txt";
  expect(titleOf({ kind: "file", path, title: "Project brief" })).toBe("Project brief");
  expect(titleOf({ kind: "file", path, title: path })).toBe(path);
  expect(titleOf({ kind: "link", url: "https://example.com/brief" })).toBe(
    "https://example.com/brief",
  );
  expect(titleOf({ kind: "link", url: "https://example.com/brief", title: "The brief" })).toBe(
    "The brief",
  );
});

it("reads saved gluon installation identities and refuses duplicates without rewriting them", () => {
  const ref = {
    quark: { id: "code", installation: "i-code", title: "Code" },
    kind: "session",
    id: "s1",
    title: "Work",
  };
  expect(decode(gluonsSchema, [ref])).toEqual([ref]);
  expect(() => decode(gluonsSchema, [ref, { ...ref, title: "Renamed" }])).toThrow();
  expect(() => decode(gluonsSchema, [{ ...ref, quark: "code" }])).toThrow();
  expect(() => decode(gluonsSchema, [{ ...ref, title: "One\tTwo" }])).toThrow();
});

it("keeps stored instructions strict and reference identities explicit", () => {
  expect(decode(instructionsSchema, "One\nTwo")).toBe("One\nTwo");
  expect(() => decode(instructionsSchema, "One\r\nTwo")).toThrow();
  expect(() => decode(instructionsSchema, " padded\n")).toThrow();
  expect(decode(given(instructionsSchema, 8_000, { empty: true }), " padded\n")).toBe("padded");
  expect(decode(given(instructionsSchema, 8_000, { empty: true }), "")).toBe("");
  expect(() => decode(conversationRefSchema, { chat: "c1", project: "p1" })).toThrow();
  expect(decode(storeSchema, { projects: [], conversations: [], sections: [] })).toEqual({
    projects: [],
    conversations: [],
    sections: [],
  });
});

it("asks before deleting by the act and the name, then what stays and what work stops, bounded", () => {
  expect(chatGoes({ name: "Read the lease." }, true)).toEqual({
    title: "Delete chat “Read the lease.”?",
    rows: [{ label: "Stops", value: "what it's working on", warn: true }],
  });
  expect(chatGoes({ name: "Read the lease." }, false).rows).toEqual([]);
  // A name's own curly quotes can't close its quote and name a second thing.
  expect(chatGoes({ name: "Tiles” and chat “Lease" }, false).title).toBe(
    'Delete chat “Tiles" and chat "Lease”?',
  );
  const flat = { name: "Flat", folder: "/work/flat" };
  expect(projectGoes(flat, [])).toEqual({
    title: "Delete project “Flat”?",
    rows: [{ label: "Its files stay in", value: "/work/flat" }],
  });
  const chat = (name: string) => ({ kind: "chat" as const, name });
  expect(
    projectGoes(flat, [{ kind: "main", name: "Mira" }, chat("Oak"), chat("Tiles")]).rows.at(-1),
  ).toEqual({ label: "Stops", value: "the main conversation, “Oak” and “Tiles”", warn: true });
  const busy = projectGoes(
    flat,
    Array.from({ length: 40 }, (_, n) => chat(`Chat ${n} ${"x".repeat(50)}`)),
  );
  expect(busy.rows.at(-1)?.value.length).toBeLessThanOrEqual(2000);
});
