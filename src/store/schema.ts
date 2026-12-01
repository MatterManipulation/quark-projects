// Projects' one stored format and its canonical schema check.
import { chmodSync, closeSync, mkdirSync, openSync, readSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import Database from "better-sqlite3";
import * as Effect from "effect/Effect";
import { ProjectsFormatUnsupported, ProjectsOpenFailed } from "../errors.js";
import {
  AUTOMATIC_TURNS,
  GLUONS_PER_PROJECT,
  INSTRUCTIONS_CHARS,
  ITEMS_PER_PROJECT,
  MESSAGE_CHARS,
  NAME_CHARS,
} from "../model.js";

const FORMAT = 6;

/** A clean header decides the format; a nonempty WAL may hold a newer one.
 * Format 0 needs SQLite's schema check, which may create side files. Reading
 * a WAL may rebuild its SHM index, leaving database and WAL data untouched. */
function readFormat(file: string): number | "new" | undefined {
  if (!statSync(file, { throwIfNoEntry: false })?.size) return "new";
  if (statSync(`${file}-wal`, { throwIfNoEntry: false })?.size) return undefined;
  const fd = openSync(file, "r");
  try {
    const header = Buffer.alloc(100);
    if (
      readSync(fd, header, 0, header.length, 0) !== header.length ||
      header.toString("utf8", 0, 16) !== "SQLite format 3\0"
    )
      throw new Database.SqliteError("file is not a database", "SQLITE_NOTADB");
    return header.readInt32BE(60);
  } finally {
    closeSync(fd);
  }
}
const id = (column: string) =>
  `${column} TEXT NOT NULL CHECK(length(${column}) BETWEEN 1 AND 24 AND ${column} NOT GLOB '*[^a-z0-9]*')`;
const key = (column: string) =>
  `${column} TEXT NOT NULL CHECK(length(${column}) BETWEEN 1 AND 128 AND ${column} NOT GLOB '*[^a-z0-9-]*' AND substr(${column},1,1) != '-')`;

const oneLine = (column: string, max: number) =>
  `${column} TEXT NOT NULL CHECK(length(trim(${column})) BETWEEN 1 AND ${max} AND ${column}=trim(${column}) AND instr(${column},char(10))=0 AND instr(${column},char(13))=0 AND instr(${column},char(8232))=0 AND instr(${column},char(8233))=0)`;
/** What waits to reach a conversation's agent, in order. Format 6 keeps who
 * wrote it as Matter stamped them, which it passes on. */
const OUTBOX = `CREATE TABLE outbox (
  seq INTEGER PRIMARY KEY,
  conversation TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  -- The agent that wrote it as Matter stamped it (Call.agent, JSON), passed on
  -- as its writer; NULL: a quark's words through the inbox.
  writer TEXT CHECK(writer IS NULL OR (json_valid(writer) AND json_type(writer) = 'object')),
  text TEXT NOT NULL CHECK(length(trim(text)) BETWEEN 1 AND ${MESSAGE_CHARS}),
  held INTEGER NOT NULL CHECK(held IN (0,1)),
  UNIQUE(conversation,id)
) STRICT;`;
const schema = `
-- A named group of projects, in the order the person chooses. The same name in
-- any case SQLite folds, ASCII's, is the same section. None is empty: a
-- project's leaving removes it.
CREATE TABLE sections (
  ${id("id")} PRIMARY KEY,
  ${oneLine("name", NAME_CHARS)} COLLATE NOCASE UNIQUE,
  position INTEGER NOT NULL UNIQUE CHECK(position >= 0)
) STRICT;
CREATE TABLE projects (
  ${id("id")} PRIMARY KEY,
  ${oneLine("name", NAME_CHARS)},
  folder TEXT NOT NULL CHECK(length(folder) BETWEEN 1 AND 4096),
  instructions TEXT NOT NULL CHECK(length(instructions) <= ${INSTRUCTIONS_CHARS} AND instructions=trim(instructions,char(32,9,10)) AND instr(instructions,char(13))=0 AND instr(instructions,char(8232))=0 AND instr(instructions,char(8233))=0),
  at INTEGER NOT NULL CHECK(at >= 0),
  -- The gluons it holds, Matter's references as they came, in the person's order.
  gluons TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(gluons) AND json_type(gluons) = 'array' AND json_array_length(gluons) <= ${GLUONS_PER_PROJECT}),
  section TEXT REFERENCES sections(id),
  -- Its place among all projects: a group's order is its projects sorted by this.
  position INTEGER NOT NULL UNIQUE CHECK(position >= 0)
) STRICT;
CREATE TRIGGER section_left AFTER UPDATE OF section ON projects
WHEN old.section IS NOT new.section AND NOT EXISTS(SELECT 1 FROM projects WHERE section=old.section)
BEGIN DELETE FROM sections WHERE id=old.section; END;
CREATE TRIGGER section_emptied AFTER DELETE ON projects
WHEN NOT EXISTS(SELECT 1 FROM projects WHERE section=old.section)
BEGIN DELETE FROM sections WHERE id=old.section; END;
-- Where the person talks to the project's main agent: its main conversation,
-- one for the project's life, under the main agent's name, or a chat, by its title.
CREATE TABLE conversations (
  ${id("id")} PRIMARY KEY,
  project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  ${key("key")} UNIQUE,
  ${oneLine("name", NAME_CHARS)},
  engine TEXT NOT NULL CHECK(length(engine) BETWEEN 1 AND 132),
  main INTEGER NOT NULL CHECK(main IN (0,1)),
  -- A chat is titled from its first message, or by the person; until then it is untitled.
  titled INTEGER NOT NULL CHECK(titled IN (0,1)),
  -- Messages left that may reach its agent before the person's next one or Continue.
  budget INTEGER NOT NULL CHECK(budget BETWEEN 0 AND ${AUTOMATIC_TURNS}),
  -- When the person last wrote in it, as its journal says: a later message refills the budget.
  person_at INTEGER NOT NULL CHECK(person_at >= 0),
  at INTEGER NOT NULL CHECK(at >= 0),
  forked INTEGER NOT NULL DEFAULT 0 CHECK(forked IN (0,1) AND (forked = 0 OR main = 0)),
  pinned INTEGER CHECK(pinned IS NULL OR (pinned >= 0 AND main = 0)),
  archived INTEGER CHECK(archived IS NULL OR (archived >= 0 AND main = 0 AND pinned IS NULL)),
  CHECK(main = 0 OR titled = 1),
  UNIQUE(id, project)
) STRICT;
CREATE UNIQUE INDEX one_main ON conversations(project) WHERE main = 1;
CREATE TRIGGER conversation_fixed BEFORE UPDATE OF id, project, key, engine, main ON conversations
BEGIN SELECT RAISE(ABORT, 'conversation_fixed'); END;
CREATE TRIGGER main_stays BEFORE DELETE ON conversations
WHEN old.main = 1 AND EXISTS(SELECT 1 FROM projects WHERE id = old.project)
BEGIN SELECT RAISE(ABORT, 'main_stays'); END;
-- Its files and links: one per address, the title the person or an agent gave it.
CREATE TABLE items (
  id INTEGER PRIMARY KEY,
  project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('file','link')),
  address TEXT NOT NULL CHECK(length(address) BETWEEN 1 AND 4096),
  title TEXT CHECK(title IS NULL OR (length(trim(title)) BETWEEN 1 AND 200 AND title=trim(title) AND instr(title,char(10))=0 AND instr(title,char(13))=0 AND instr(title,char(8232))=0 AND instr(title,char(8233))=0)),
  UNIQUE(project,kind,address)
) STRICT;
CREATE TRIGGER item_limit BEFORE INSERT ON items
WHEN (SELECT count(*) FROM items WHERE project = new.project) >= ${ITEMS_PER_PROJECT}
BEGIN SELECT RAISE(ABORT, 'item_limit'); END;
-- What waits to reach a conversation's agent, in order: held while its
-- budget is spent, until the person writes or presses Continue.
${OUTBOX}
-- The search index: what agents' journals said, derived from them and read
-- again with them. A line is one of its project's conversations'.
CREATE TABLE lines (
  id INTEGER PRIMARY KEY,
  project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  agent TEXT NOT NULL,
  entry TEXT NOT NULL CHECK(length(entry) > 0),
  kind TEXT NOT NULL CHECK(kind IN ('message','reply')),
  turn TEXT CHECK(turn IS NULL OR length(turn) > 0),
  at INTEGER NOT NULL CHECK(at >= 0),
  -- Who said it; NULL: the person.
  author TEXT CHECK(author IS NULL OR length(author) BETWEEN 1 AND 256),
  text TEXT NOT NULL,
  UNIQUE(agent,entry)
) STRICT;
CREATE INDEX lines_turn ON lines(agent,turn);
CREATE TRIGGER line_owner BEFORE INSERT ON lines
WHEN NOT EXISTS(SELECT 1 FROM conversations WHERE project=new.project AND key=new.agent)
BEGIN SELECT RAISE(ABORT, 'line_owner'); END;
CREATE TRIGGER conversation_lines AFTER DELETE ON conversations BEGIN DELETE FROM lines WHERE agent=old.key; END;
CREATE VIRTUAL TABLE line_search USING fts5(text, content=lines, content_rowid=id, tokenize='unicode61');
CREATE TRIGGER line_insert AFTER INSERT ON lines BEGIN
  INSERT INTO line_search(rowid,text) VALUES(new.id,new.text);
END;
CREATE TRIGGER line_delete AFTER DELETE ON lines BEGIN
  INSERT INTO line_search(line_search,rowid,text) VALUES('delete',old.id,old.text);
END;
CREATE VIRTUAL TABLE chat_search USING fts5(name, content=conversations, content_rowid=rowid, tokenize='unicode61');
CREATE TRIGGER chat_insert AFTER INSERT ON conversations BEGIN
  INSERT INTO chat_search(rowid,name) VALUES(new.rowid,new.name);
END;
CREATE TRIGGER chat_delete AFTER DELETE ON conversations BEGIN
  INSERT INTO chat_search(chat_search,rowid,name) VALUES('delete',old.rowid,old.name);
END;
CREATE TRIGGER chat_rename AFTER UPDATE OF name ON conversations BEGIN
  INSERT INTO chat_search(chat_search,rowid,name) VALUES('delete',old.rowid,old.name);
  INSERT INTO chat_search(rowid,name) VALUES(new.rowid,new.name);
END;
CREATE VIRTUAL TABLE name_search USING fts5(name, content=projects, content_rowid=rowid, tokenize='unicode61');
CREATE TRIGGER name_insert AFTER INSERT ON projects BEGIN
  INSERT INTO name_search(rowid,name) VALUES(new.rowid,new.name);
END;
CREATE TRIGGER name_delete AFTER DELETE ON projects BEGIN
  INSERT INTO name_search(name_search,rowid,name) VALUES('delete',old.rowid,old.name);
END;
CREATE TRIGGER name_update AFTER UPDATE OF name ON projects BEGIN
  INSERT INTO name_search(name_search,rowid,name) VALUES('delete',old.rowid,old.name);
  INSERT INTO name_search(rowid,name) VALUES(new.rowid,new.name);
END;
`;

type Definition = {
  type: string;
  name: string;
  tbl_name: string;
  sql: string | null;
};
/** Every object, including implicit indexes and objects on FTS shadow tables.
 * Only SQLite's own shadow-table definitions may vary across SQLite versions. */
const definitions = (db: Database.Database, shadowTables: ReadonlySet<string>) =>
  JSON.stringify(
    db
      .prepare<[], Definition>(
        "SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name, tbl_name",
      )
      .all()
      .map((definition) =>
        definition.type === "table" &&
        definition.tbl_name === definition.name &&
        shadowTables.has(definition.name)
          ? { ...definition, sql: null }
          : definition,
      ),
  );
/** Only the virtual tables declared by our schema can supply these exact
 * shadow names. Never infer an exemption from an incoming object's name. */
function canonical() {
  const db = new Database(":memory:");
  try {
    db.exec(schema);
    const shadowTables = new Set(
      db
        .prepare<[], { name: string }>(
          "SELECT name FROM pragma_table_list WHERE schema='main' AND type='shadow'",
        )
        .all()
        .map(({ name }) => name),
    );
    return { definitions: definitions(db, shadowTables), shadowTables };
  } finally {
    db.close();
  }
}

/** Only the person reads their data; SQLite inherits the database's mode. */
const own = (file: string) => {
  if (process.platform !== "win32") chmodSync(file, 0o600);
};

const checked = Symbol("checked format");
type CheckedFormat = {
  readonly [checked]: true;
  readonly file: string;
  readonly kind: "new" | "empty" | "current";
};
const attempt = <A>(file: string, work: () => A) =>
  Effect.try({ try: work, catch: (cause) => new ProjectsOpenFailed({ file, cause }) });
const close = (db: Database.Database) => Effect.sync(() => db.close());

/** A numbered header is checked before SQLite opens; the current schema and
 * formats read through WAL are still checked by SQLite itself. */
const checkDatabase = Effect.fn(function* (file: string) {
  const accept = (kind: CheckedFormat["kind"]): CheckedFormat => ({ [checked]: true, file, kind });
  const header = yield* attempt(file, () => readFormat(file));
  if (header === "new") return accept("new");
  if (header !== undefined && header !== 0 && header !== FORMAT)
    return yield* new ProjectsFormatUnsupported({
      file,
      format: { kind: "unknown", version: header },
    });
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const db = yield* Effect.acquireRelease(
        attempt(file, () => new Database(file, { readonly: true, fileMustExist: true })),
        close,
      );
      const version = yield* attempt(file, () =>
        Number(db.pragma("user_version", { simple: true })),
      );
      if (
        version === 0 &&
        !(yield* attempt(file, () => db.prepare("SELECT name FROM sqlite_schema LIMIT 1").get()))
      )
        return accept("empty");
      if (version !== FORMAT)
        return yield* new ProjectsFormatUnsupported({ file, format: { kind: "unknown", version } });
      const expected = canonical();
      if (
        (yield* attempt(file, () => definitions(db, expected.shadowTables))) !==
        expected.definitions
      )
        return yield* new ProjectsFormatUnsupported({
          file,
          format: { kind: "noncanonical", version },
        });
      return accept("current");
    }),
  );
});

/** Write access requires a completed read-only check, never an unchecked path. */
const writableDatabase = (proof: CheckedFormat) =>
  Effect.acquireRelease(
    attempt(proof.file, () => {
      mkdirSync(dirname(proof.file), { recursive: true, mode: 0o700 });
      return new Database(proof.file, { fileMustExist: proof.kind !== "new" });
    }),
    close,
  );

/** One owner orders validation before write access and initialization. */
export const openDatabase = Effect.fn(function* (dataDir: string) {
  const proof = yield* checkDatabase(join(dataDir, "projects.db"));
  const db = yield* writableDatabase(proof);
  const { file } = proof;
  yield* attempt(file, () => {
    own(file);
    db.pragma("journal_mode = WAL");
    db.pragma("synchronous = NORMAL");
    db.pragma("foreign_keys = ON");
    if (proof.kind !== "current")
      db.transaction(() => {
        db.exec(schema);
        db.pragma(`user_version = ${FORMAT}`);
      })();
  });
  return { db, file };
});
