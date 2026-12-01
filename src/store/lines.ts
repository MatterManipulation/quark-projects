// The search index: what agents' journals said, derived from them and read
// again with them, and what is found by names, titles and lines.
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { ProjectNotFound } from "../errors.js";
import type { Line } from "../journals.js";
import { headOf, type Project } from "../model.js";
import { MATCH_END, MATCH_START } from "../search.js";
import { done, type Kit } from "./kit.js";
import * as rows from "./rows.js";

/** A line as `lines` keeps it. */
type LineRow = Omit<Line, "author" | "turn"> & { author: string | null; turn: string | null };
const sameLine = (row: LineRow, line: Line | undefined) =>
  row.entry === line?.entry &&
  row.kind === line.kind &&
  row.turn === line.turn &&
  row.at === line.at &&
  row.author === (line.author ?? null) &&
  row.text === line.text;

type Found = {
  readonly project: string;
  readonly lines: readonly { readonly author?: string; readonly text: string }[];
} & (
  | { readonly chat?: never; readonly title?: never }
  | { readonly chat: string; readonly title: string }
);
type FoundRow = { project: string; agent: string } & (
  | { chat: null; title: null }
  | { chat: string; title: string }
);
const placeOf = (row: FoundRow) => (row.chat !== null ? { chat: row.chat, title: row.title } : {});

/** Each word of `query` as a literal word start, all of them to match: never the caller's text as FTS syntax. */
const prefixes = (query: string) =>
  query
    .trim()
    .split(/\s+/u)
    .map((word) => `"${word.replaceAll('"', '""')}"*`)
    .join(" AND ");

const PROJECTS_PAGE = 50;
const FOUND_PAGE = 10;
const LINES_FOUND = 5;
const LINE_CHARS = 300;

// The index, from journals.

function insertLines(q: rows.Prepare, project: string, agent: string, lines: readonly Line[]) {
  const insert = q(
    "INSERT INTO lines(project,agent,entry,kind,turn,at,author,text) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
  );
  for (const line of lines)
    insert.run(
      project,
      agent,
      line.entry,
      line.kind,
      line.turn,
      line.at,
      line.author ?? null,
      line.text,
    );
}
/** Adds what `agent`'s journal said, line by line, once each. */
const index =
  ({ prepare: q, write }: Kit) =>
  (project: string, agent: string, lines: readonly Line[]) =>
    write(() => {
      insertLines(q, project, agent, lines);
      return done(undefined);
    });
/** Indexes `agent`'s journal again, whole, as Matter read it again; the usual
 * news that nothing changed writes nothing. */
const reindex =
  ({ prepare: q, write }: Kit) =>
  (project: string, agent: string, lines: readonly Line[]) =>
    write(() => {
      const kept = q(
        "SELECT entry,kind,turn,at,author,text FROM lines WHERE agent=? ORDER BY id",
      ).all(agent) as LineRow[];
      if (kept.length === lines.length && kept.every((row, index) => sameLine(row, lines[index])))
        return done(undefined);
      q("DELETE FROM lines WHERE agent=?").run(agent);
      insertLines(q, project, agent, lines);
      return done(undefined);
    });

// Finding.

/** Every project, oldest first, a page from `from`; `next`, where the next page starts. */
const findProjects =
  ({ prepare: q, read }: Kit) =>
  (from: number) =>
    read((): { projects: Pick<Project, "id" | "name">[]; next?: number } => {
      const found = q("SELECT id,name FROM projects ORDER BY rowid LIMIT ? OFFSET ?").all(
        PROJECTS_PAGE + 1,
        from,
      ) as Pick<Project, "id" | "name">[];
      return {
        projects: found.slice(0, PROJECTS_PAGE),
        ...(found.length > PROJECTS_PAGE ? { next: from + PROJECTS_PAGE } : {}),
      };
    });

function matching(
  q: rows.Prepare,
  match: string,
  { project, from }: { project: string | undefined; from: number },
): FoundRow[] {
  const said =
    "SELECT l.agent FROM lines l JOIN line_search ON line_search.rowid=l.id WHERE line_search MATCH @match";
  return q(
    `SELECT project, chat, agent, title FROM (
            SELECT c.project, CASE WHEN c.main=1 THEN NULL ELSE c.id END AS chat, c.key AS agent,
                CASE WHEN c.main=1 THEN NULL ELSE c.name END AS title, c.at AS at
              FROM conversations c WHERE (
                (c.main=0 AND c.rowid IN (SELECT rowid FROM chat_search WHERE chat_search MATCH @match))
                OR (c.main=1 AND c.project IN (SELECT p.id FROM projects p WHERE p.rowid IN (SELECT rowid FROM name_search WHERE name_search MATCH @match)))
                OR c.key IN (${said}))
          ) WHERE (@project IS NULL OR project=@project)
          ORDER BY at DESC, agent LIMIT @limit OFFSET @from`,
  ).all({
    match,
    project: project ?? null,
    limit: FOUND_PAGE + 1,
    from,
  }) as FoundRow[];
}
/** What `match` found where `place` is, with up to five of its lines there. */
function shaped(q: rows.Prepare, match: string, place: FoundRow): Found {
  const lines = q(
    `SELECT l.author, snippet(line_search,0,'${MATCH_START}','${MATCH_END}','…',24) AS text
              FROM lines l JOIN line_search ON line_search.rowid=l.id
              WHERE l.agent=@agent AND line_search MATCH @match ORDER BY l.at, l.id LIMIT ${LINES_FOUND}`,
  ).all({ agent: place.agent, match }) as { author: string | null; text: string }[];
  return {
    project: place.project,
    ...placeOf(place),
    lines: lines.map((line) => ({
      ...(line.author !== null ? { author: line.author } : {}),
      text: headOf(line.text, LINE_CHARS),
    })),
  };
}

const search =
  ({ prepare: q, read }: Kit) =>
  (query: string, { project, from = 0 }: { project?: string; from?: number } = {}) =>
    read((): Result.Result<{ found: Found[]; next?: number }, ProjectNotFound> => {
      if (project && !rows.project(q, project))
        return Result.fail(new ProjectNotFound({ id: project }));
      const match = prefixes(query);
      const places = matching(q, match, { project, from });
      return Result.succeed({
        found: places.slice(0, FOUND_PAGE).map((place) => shaped(q, match, place)),
        ...(places.length > FOUND_PAGE ? { next: from + FOUND_PAGE } : {}),
      });
    }).pipe(Effect.flatMap(Effect.fromResult));

export const linesOf = (kit: Kit) => ({
  index: index(kit),
  reindex: reindex(kit),
  findProjects: findProjects(kit),
  search: search(kit),
});
