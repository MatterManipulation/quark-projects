import {
  type AgentEntry,
  agentDescriptorSchema,
  type CallAgent,
  GLUON_LIMITS,
  type GluonRef,
  gluonLines,
} from "@matter/sdk";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { expect, it } from "vitest";
import { conversationDescriptor, placeOf, pointerLines } from "../src/instructions.js";
import {
  journalLines,
  lastAnswer,
  personWrote,
  READ_CHARS,
  readPage,
  statusOf,
  transcript,
} from "../src/journals.js";
import {
  agentName,
  GLUONS_PER_PROJECT,
  headOf,
  INSTRUCTIONS_CHARS,
  ITEMS_PER_PROJECT,
  type Item,
  MESSAGE_CHARS,
  NAME_CHARS,
  said,
  signed,
  titleFrom,
  type Writer,
} from "../src/model.js";
import { idle } from "./scripted-agents.js";

/** A chat's agent as Matter stamps its call. */
const claude: CallAgent = {
  kind: "quark",
  id: "a1",
  access: "asks",
  quark: { id: "projects", title: "Projects" },
  name: "Claude",
};
const checkout: GluonRef = {
  quark: { id: "code", installation: "i-code", title: "Code" },
  kind: "session",
  id: "s1",
  title: "Checkout",
};
const entries: AgentEntry[] = [
  {
    kind: "message",
    id: "m1",
    at: 1,
    from: { kind: "agent", name: "Apartment" },
    text: "Read the lease.",
    delivery: { state: "accepted", turn: "u1" },
  },
  { kind: "reply", id: "r1", at: 2, turn: "u1", text: "Reading it." },
  { kind: "reply", id: "sub", at: 3, turn: "u1", text: "A subagent's note.", parent: "call1" },
  { kind: "reply", id: "r2", at: 4, turn: "u1", text: "The deposit clause is unusual." },
  { kind: "turn", id: "u1", at: 5, outcome: "completed" },
  {
    kind: "message",
    id: "m2",
    at: 6,
    from: { kind: "person" },
    text: "Typed, then taken back by Stop.",
    delivery: { state: "dropped" },
  },
];

it("keeps the latest own answer, preferring a final reply and retaining it after a stop", () => {
  expect(lastAnswer(entries)).toEqual({ text: "The deposit clause is unusual.", at: 5 });
  const marked: AgentEntry[] = [
    { kind: "reply", id: "a", at: 1, turn: "u2", text: "The answer.", final: true },
    { kind: "reply", id: "b", at: 2, turn: "u2", text: "Afterthought." },
    { kind: "turn", id: "u2", at: 3, outcome: "failed" },
  ];
  expect(lastAnswer(marked)).toEqual({ text: "The answer.", at: 3 });
  expect(
    lastAnswer([
      ...marked,
      { kind: "reply", id: "blank", at: 4, turn: "u4", text: "  \n" },
      { kind: "turn", id: "u4", at: 5, outcome: "completed" },
    ]),
  ).toEqual({ text: "The answer.", at: 3 });
  expect(lastAnswer([...marked, { kind: "turn", id: "u3", at: 9, outcome: "cancelled" }])).toEqual({
    text: "The answer.",
    at: 3,
  });
  expect(lastAnswer([])).toBeUndefined();
});

it("indexes what ended turns said, and gives agents the conversation without words Stop gave back", () => {
  expect(journalLines(entries, "Lease").map(({ entry, author }) => [entry, author])).toEqual([
    ["m1", "Apartment"],
    ["r1", "Lease"],
    ["r2", "Lease"],
  ]);
  expect(transcript(entries, "Lease").map((line) => line.text)).toEqual([
    "Read the lease.",
    "Reading it.",
    "The deposit clause is unusual.",
  ]);
});

it("names what Projects passed on by its writer, in Matter's words, and its own by the quark", () => {
  const told = (id: string, writer?: string): AgentEntry => ({
    kind: "message",
    id,
    at: 1,
    from: { kind: "quark" },
    quark: { id: "projects", title: "Projects" },
    ...(writer === undefined ? {} : { writer }),
    text: "Status?",
    delivery: { state: "accepted", turn: "u1" },
  });
  const lines = transcript(
    [told("m1", 'the "Code" quark\'s agent "Fix login"'), told("m2")],
    "Lease",
  );
  expect(lines.map((line) => line.from)).toEqual([
    'the "Code" quark\'s agent "Fix login"',
    "Projects",
  ]);
});

it("knows when the person last wrote by their own hand", () => {
  const scheduled: AgentEntry = {
    kind: "message",
    id: "s1",
    at: 9,
    from: { kind: "person" },
    text: "Daily check",
    delivery: { state: "accepted", turn: "u3" },
    schedule: { id: "s", occurrence: "o" },
  };
  expect(personWrote([...entries, scheduled])).toBe(6);
  expect(personWrote(entries.slice(0, 5))).toBeUndefined();
});

it("says an agent can't go on when its latest message never reached a turn", () => {
  const refused: AgentEntry = {
    kind: "message",
    id: "m3",
    at: 7,
    from: { kind: "quark" },
    text: "More",
    delivery: { state: "rejected", reason: "The journal is full." },
  };
  expect(statusOf({ state: idle, entries: [...entries, refused] }).refused).toBe(
    "The journal is full.",
  );
  expect(statusOf({ state: idle, entries }).refused).toBeUndefined();
});

it("says since when an agent stands as it does, and how its last turn ended while it rests", () => {
  const started: AgentEntry = { kind: "start", id: "t9", at: 40, turn: "u9" };
  const failed: AgentEntry = {
    kind: "turn",
    id: "u9",
    at: 50,
    outcome: "failed",
    cause: { kind: "usageLimit" },
  };
  // At work: since its turn started.
  expect(
    statusOf({ state: { ...idle, settled: false }, entries: [...entries, started] }),
  ).toMatchObject({ since: 40 });
  expect(
    statusOf({ state: { ...idle, settled: false }, entries: [...entries, started] }).ended,
  ).toBe(undefined);
  // Asking: since the last thing it did, as the journal says nothing at the ask.
  const asking = {
    ...idle,
    settled: false,
    waiting: [{ id: "q", kind: "question" as const, title: "Which?" }],
  };
  expect(statusOf({ state: asking, entries: [...entries, started] }).since).toBe(40);
  // At rest: since its last turn ended, and how, by the cause the engine named.
  expect(statusOf({ state: idle, entries: [...entries, started, failed] })).toMatchObject({
    since: 50,
    ended: { outcome: "failed", cause: "usageLimit" },
  });
  expect(statusOf({ state: idle, entries }).ended).toEqual({ outcome: "completed" });
});

it("frames an agent's words, then where to answer it, and refuses what wouldn't fit one message", () => {
  const words = (writer: Writer, text: string) => Result.getOrThrow(said(writer, text));
  // Matter names the writer: the words carry only where to answer, by ID.
  expect(words({ kind: "agent", agent: claude, at: { chat: "h1" } }, "Done?")).toBe(
    "Done?\n\nTo answer, write to chat h1.",
  );
  expect(words({ kind: "agent", agent: claude, at: { project: "p1" } }, "Done?")).toBe(
    "Done?\n\nTo answer, write to project p1's main conversation.",
  );
  // An agent elsewhere is answered where it reads: its words alone.
  expect(words({ kind: "agent", agent: claude }, " Done? ")).toBe("Done?");
  // Its words, then where to answer: all of it within one message.
  const gardener = { kind: "agent", agent: claude, at: { project: "p2" } } as const;
  const room = MESSAGE_CHARS - words(gardener, "x").length + 1;
  expect(words(gardener, "x".repeat(room))).toHaveLength(MESSAGE_CHARS);
  expect(said(gardener, "x".repeat(room + 1))).toEqual(
    Result.fail(expect.objectContaining({ _tag: "MESSAGE_INVALID", room })),
  );
  expect(said(gardener, "  \n ")).toEqual(
    Result.fail(expect.objectContaining({ _tag: "MESSAGE_INVALID", room: 0 })),
  );
});

it("points agents to the project's files and links, a line each, naming the rest past what fits", () => {
  const only = (items: Item[]) => pointerLines({ items, gluons: [] });
  expect(only([])).toBe("");
  expect(
    only([
      { kind: "link", url: "https://example.com/lease", title: "Lease" },
      { kind: "file", path: "/work/plan.pdf" },
    ]),
  ).toBe('The project\'s files and links:\n- "Lease": https://example.com/lease\n- /work/plan.pdf');
  const many = Array.from({ length: 12 }, (_, n) => ({ kind: "file" as const, path: `/f${n}` }));
  const lines = only(many).split("\n");
  expect(lines).toHaveLength(12);
  expect(lines.at(-1)).toContain("2 more");
  const long = Array.from({ length: 6 }, (_, n) => ({
    kind: "file" as const,
    path: `/${"x".repeat(4_000)}${n}`,
  }));
  // Past what the lines may hold in all, as long paths are, the rest are named too.
  expect(only(long).split("\n").at(-1)).toContain("3 more");
});

it("points agents to the gluons the project holds in Matter's lines", () => {
  const sessions = [checkout, { ...checkout, id: "s2", title: "Release" }];
  expect(pointerLines({ items: [], gluons: sessions })).toBe(gluonLines(sessions));
});

it("tells an agent the most a project holds within what Matter takes for its instructions", () => {
  const most = {
    id: "p".repeat(24),
    name: "n".repeat(NAME_CHARS),
    folder: `/${"f".repeat(4_095)}`,
    instructions: "i".repeat(INSTRUCTIONS_CHARS),
    items: Array.from({ length: ITEMS_PER_PROJECT }, (_, n) => ({
      kind: "file" as const,
      path: `/${"p".repeat(4_000)}${n}`,
      title: "t".repeat(200),
    })),
    gluons: Array.from({ length: GLUONS_PER_PROJECT }, (_, n) => ({
      quark: { id: "code", installation: "i-code", title: "q".repeat(256) },
      kind: "session",
      id: `${n}${"x".repeat(GLUON_LIMITS.id - 2)}`,
      title: "g".repeat(GLUON_LIMITS.title),
    })),
  };
  const talker = {
    id: "c".repeat(24),
    project: "p".repeat(24),
    name: "n".repeat(NAME_CHARS),
    kind: "main" as const,
    engine: "claude" as const,
  };
  for (const descriptor of [
    conversationDescriptor(most, talker.name, talker, talker.name),
    conversationDescriptor(most, talker.name, { ...talker, kind: "chat" }, "Claude"),
  ])
    expect(
      Schema.decodeUnknownSync(agentDescriptorSchema, { onExcessProperty: "error" })(descriptor),
    ).toEqual(descriptor);
  expect(pointerLines(most).match(/more: matter_projects_read_project lists them/g)).toHaveLength(
    2,
  );
});

it("titles a chat from the person's first line, up to a name's 64 characters, cut after a whole word", () => {
  expect(titleFrom("  hey  \n\nmore")).toBe("hey");
  expect(titleFrom("QA: use matter_projects_edit_project to rename the project")).toBe(
    "QA: use matter_projects_edit_project to rename the project",
  );
  const full = "x".repeat(NAME_CHARS);
  expect(titleFrom(full)).toBe(full);
  // A word that ends right where the title's room does is whole.
  const words = `${"a".repeat(NAME_CHARS - 12)} ${"b".repeat(10)}`;
  expect(titleFrom(`${words} tail`)).toBe(`${words}…`);
  expect(titleFrom(`Refactor ${"i".repeat(70)}`)).toBe("Refactor…");
  // Within the first word only when it alone runs on, and never part of a character.
  expect(titleFrom("x".repeat(80))).toBe(`${"x".repeat(NAME_CHARS - 1)}…`);
  const before = "a".repeat(NAME_CHARS - 2);
  expect(titleFrom(`${before}😀 more`)).toBe(`${before}…`);
  expect(titleFrom("\n \n")).toBeUndefined();
});

it("names an agent: the main conversation's as the person named it, a chat's by the engine it runs on", () => {
  expect(agentName("Reader", "main", "claude")).toBe("Reader");
  expect(agentName("Reader", "chat", "claude")).toBe("Claude");
  expect(agentName("Reader", "chat", "codex")).toBe("Codex");
});

it("cuts text to a limit's UTF-16 units at its start or with an ellipsis, never part of a character as a person reads one", () => {
  // A flag, an accent and a family are one character each.
  expect(headOf("ab🇷🇴", 4)).toBe("ab");
  expect(headOf("cafe\u0301", 4)).toBe("caf");
  expect(headOf("👨‍👩‍👧 x", 3)).toBe("");
  expect(headOf("ab😀", 4)).toBe("ab😀");
  expect(headOf("ab😀", 3)).toBe("ab");
  expect(placeOf("P".repeat(64), `${"T".repeat(51)}😀 more`)).toBe(
    `${"P".repeat(64)} › ${"T".repeat(51)}…`,
  );
});

it("tells every agent of a project it is its main agent, working where its place says, under its own name", () => {
  const project = {
    id: "p1",
    name: "Apartment",
    folder: "/work",
    instructions: "",
    items: [],
    gluons: [],
  };
  const main = {
    id: "c1",
    project: "p1",
    name: "Reader",
    kind: "main" as const,
    engine: "claude" as const,
  };
  const chat = { ...main, id: "h1", name: "Kitchen", kind: "chat" as const };
  expect(conversationDescriptor(project, "Reader", main, "Reader")).toMatchObject({
    name: "Reader",
    place: "Apartment",
    opens: { kind: "place", view: "projects", params: { project: "p1" } },
  });
  expect(conversationDescriptor(project, "Reader", chat, "Claude")).toMatchObject({
    name: "Claude",
    place: "Apartment › Kitchen",
    opens: { kind: "place", view: "projects", params: { chat: "h1" } },
  });
  expect(conversationDescriptor(project, "Reader", chat, "Claude").instructions).toContain(
    'You are "Reader", this project\'s main agent, in a chat the person started beside your main conversation',
  );
  for (const talker of [main, chat])
    expect(conversationDescriptor(project, "Reader", talker, "Claude").instructions).toContain(
      "To the person, name a chat or project by its title, never by its ID.",
    );
});

it("reads a conversation newest first, a page at a time, as much as a page holds", () => {
  const lines = ["a", "b", "c", "d"].map((each) => ({ text: each.repeat(READ_CHARS / 3) }));
  const newest = readPage(lines);
  expect(newest).toEqual({ lines: lines.slice(1), before: 1 });
  expect(readPage(lines, newest.before)).toEqual({ lines: lines.slice(0, 1) });
  // A line longer than a page comes whole, on a page of its own.
  const report = { text: "x".repeat(READ_CHARS + 5) };
  const around = [{ text: "a" }, report, { text: "b" }];
  expect(readPage(around)).toEqual({ lines: [{ text: "b" }], before: 2 });
  expect(readPage(around, 2)).toEqual({ lines: [report], before: 1 });
  expect(readPage([])).toEqual({ lines: [] });
});

it("takes a turn's answer from the agent's own replies, never a subagent's, marked final or last", () => {
  const own = (id: string, text: string, final?: true): AgentEntry => ({
    kind: "reply",
    id,
    at: 5,
    turn: "u1",
    text,
    ...(final ? { final } : {}),
  });
  const child = (id: string, text: string, final?: true): AgentEntry =>
    ({
      ...own(id, text, final),
      parent: "tool-1",
    }) as AgentEntry;
  const end: AgentEntry = { kind: "turn", id: "u1", at: 9, outcome: "completed" };
  const after = [
    own("r1", "Mine."),
    child("r2", "The subagent's."),
    child("r3", "Its final.", true),
    end,
  ];
  expect(lastAnswer(after)).toEqual({ text: "Mine.", at: 9 });
  const childOnly = [child("r4", "Only the subagent.", true), end];
  expect(lastAnswer(childOnly)).toBeUndefined();
});

it("gives agents a conversation without words Stop gave back or Matter dropped", () => {
  const person = (
    id: string,
    text: string,
    delivery: Extract<AgentEntry, { kind: "message" }>["delivery"],
  ): AgentEntry => ({
    kind: "message",
    id,
    at: 1,
    from: { kind: "person" },
    text,
    delivery,
  });
  expect(
    transcript(
      [
        person("m1", "Kept.", { state: "accepted", turn: "u1" }),
        person("m2", "Given back.", { state: "returning" }),
        person("m3", "Dropped.", { state: "dropped" }),
      ],
      "Claude",
    ).map((line) => line.text),
  ).toEqual(["Kept."]);
});

it("counts a message's room in characters as Matter does, an emoji as one, and refuses by that same number", () => {
  const writer = { kind: "agent", agent: claude, at: { chat: "h1" } } as const;
  const room = MESSAGE_CHARS - [...signed(writer, "")].length;
  expect(Result.isSuccess(said(writer, "😀".repeat(room)))).toBe(true);
  const refused = said(writer, "😀".repeat(room + 1));
  expect(Result.isFailure(refused) && refused.failure).toMatchObject({ room });
  // Signed, the longest message still fits what Matter takes.
  const longest = Result.getOrThrow(said(writer, "😀".repeat(room)));
  expect([...longest].length).toBeLessThanOrEqual(MESSAGE_CHARS);
});
