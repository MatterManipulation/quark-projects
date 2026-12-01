// How Projects' rows read: each query once, and each row decoded by its
// schema, so a row SQLite let through that the model doesn't hold fails the read.
import type Database from "better-sqlite3";
import * as Schema from "effect/Schema";
import {
  type Conversation,
  conversationSchema,
  type Item,
  type Kept,
  type Project,
  projectSchema,
  type Section,
  type Store,
  sectionSchema,
} from "../model.js";

/** A prepared statement for `sql`, prepared once however often it runs. */
export type Prepare = (sql: string) => Database.Statement;

const strict = { onExcessProperty: "error" } as const;
const decodeProject = Schema.decodeUnknownSync(projectSchema, strict);
const decodeConversation = Schema.decodeUnknownSync(conversationSchema, strict);
const decodeSection = Schema.decodeUnknownSync(sectionSchema, strict);
const decodeJson = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Unknown));

const projectQuery = `SELECT p.id,p.name,p.folder,p.instructions,p.gluons,p.section,p.position,c.id AS conversation,
  (SELECT json_group_array(json_object('kind',kind,'address',address,'title',title)) FROM (SELECT kind,address,title FROM items WHERE project=p.id ORDER BY id)) AS items
  FROM projects p JOIN conversations c ON c.project=p.id AND c.main=1`;
const conversationQuery = `SELECT c.id,c.project,c.key,c.name,c.engine,c.at,c.main,c.titled,c.pinned,c.archived,
  EXISTS(SELECT 1 FROM outbox WHERE conversation=c.id AND held=1) AS paused
  FROM conversations c`;
interface ProjectRow extends Omit<Project, "items" | "gluons"> {
  items: string;
  gluons: string;
}
interface ItemRow {
  kind: Item["kind"];
  address: string;
  title: string | null;
}
interface ConversationRow
  extends Pick<Conversation, "id" | "project" | "key" | "name" | "engine" | "at"> {
  main: number;
  titled: number;
  paused: number;
  pinned: number | null;
  archived: number | null;
}
const keptOf = (pinned: number | null, archived: number | null): { kept?: Kept } =>
  pinned !== null
    ? { kept: { as: "pinned", at: pinned } }
    : archived !== null
      ? { kept: { as: "archived", at: archived } }
      : {};
const itemOf = ({ kind, address, title }: ItemRow) => ({
  kind,
  ...(kind === "file" ? { path: address } : { url: address }),
  ...(title !== null ? { title } : {}),
});
const projectOf = (row: ProjectRow): Project =>
  decodeProject({
    ...row,
    items: (decodeJson(row.items) as ItemRow[]).map(itemOf),
    gluons: decodeJson(row.gluons),
  });
const conversationOf = ({
  main,
  titled,
  paused,
  pinned,
  archived,
  ...row
}: ConversationRow): Conversation =>
  decodeConversation(
    main === 1
      ? { kind: "main", ...row, paused: paused === 1 }
      : {
          kind: "chat",
          ...row,
          paused: paused === 1,
          titled: titled === 1,
          ...keptOf(pinned, archived),
        },
  );
/** Every project, oldest first: where each sits for the person is its `position`. */
export const projects = (q: Prepare): Project[] =>
  (q(`${projectQuery} ORDER BY p.rowid`).all() as ProjectRow[]).map(projectOf);
/** The sections, in the person's order. */
export const sections = (q: Prepare): Section[] =>
  q("SELECT id,name FROM sections ORDER BY position")
    .all()
    .map((row) => decodeSection(row));
export function project(q: Prepare, id: string): Project | undefined {
  const row = q(`${projectQuery} WHERE p.id=?`).get(id) as ProjectRow | undefined;
  return row && projectOf(row);
}
/** A conversation by its ID: a project's main one or a chat. */
export function conversation(q: Prepare, id: string): Conversation | undefined {
  const row = q(`${conversationQuery} WHERE c.id=?`).get(id) as ConversationRow | undefined;
  return row && conversationOf(row);
}
export function conversationOfKey(q: Prepare, key: string): Conversation | undefined {
  const row = q(`${conversationQuery} WHERE c.key=?`).get(key) as ConversationRow | undefined;
  return row && conversationOf(row);
}
/** The project's conversations, its main one and its chats, oldest first. */
export const conversationsOf = (q: Prepare, project: string): Conversation[] =>
  (
    q(`${conversationQuery} WHERE c.project=? ORDER BY c.at, c.rowid`).all(
      project,
    ) as ConversationRow[]
  ).map(conversationOf);
/** All the window draws from, each list oldest first. */
export const snapshot = (q: Prepare): Store => ({
  projects: projects(q),
  conversations: (q(`${conversationQuery} ORDER BY c.at, c.rowid`).all() as ConversationRow[]).map(
    conversationOf,
  ),
  sections: sections(q),
});
