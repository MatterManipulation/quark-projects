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
/** `lines`: the IDs of those to show, as JSON. */
type FoundRow = { project: string; lines: string } & (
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

/** Where `match` is found, by name or line, newest first: a page from `from`,
 * each with the IDs of up to five of its lines that match, and one more. */
function matching(
  q: rows.Prepare,
  match: string,
  { project, from }: { project: string | undefined; from: number },
): FoundRow[] {
  // One or two letters match most lines there are: the match is walked once, for every place.
  // `+` reads `shown` as it is: an index made for this one search costs more than it saves.
  return q(
    `WITH hit AS MATERIALIZED (
            SELECT l.id, l.agent, l.at FROM line_search CROSS JOIN lines l ON l.id=line_search.rowid
              WHERE line_search MATCH @match AND (@project IS NULL OR l.project=@project)),
          place AS MATERIALIZED (
            SELECT c.project, CASE WHEN c.main=1 THEN NULL ELSE c.id END AS chat, c.key AS agent,
                CASE WHEN c.main=1 THEN NULL ELSE c.name END AS title, c.at
              FROM conversations c WHERE (
                (c.main=0 AND c.rowid IN (SELECT rowid FROM chat_search WHERE chat_search MATCH @match))
                OR (c.main=1 AND c.project IN (SELECT p.id FROM projects p WHERE p.rowid IN (SELECT rowid FROM name_search WHERE name_search MATCH @match)))
                OR c.key IN (SELECT agent FROM hit))
                AND (@project IS NULL OR c.project=@project)
              ORDER BY c.at DESC, c.key LIMIT @limit OFFSET @from),
          shown AS MATERIALIZED (
            SELECT id, agent, at FROM hit
              WHERE agent IN (SELECT agent FROM place ORDER BY at DESC, agent LIMIT ${FOUND_PAGE}))
          SELECT project, chat, title,
              (SELECT json_group_array(id) FROM (
                SELECT id FROM shown WHERE +agent=place.agent ORDER BY at, id LIMIT ${LINES_FOUND})) AS lines
            FROM place ORDER BY at DESC, agent`,
  ).all({
    match,
    project: project ?? null,
    limit: FOUND_PAGE + 1,
    from,
  }) as FoundRow[];
}
/** The lines of `ids`, by ID, with what `match` found in them marked. */
function marked(q: rows.Prepare, match: string, ids: readonly number[]) {
  if (ids.length === 0) return new Map<number, Found["lines"][number]>();
  // `+` keeps this one walk of the match too, not one for each line.
  const lines = q(
    `SELECT l.id, l.author, snippet(line_search,0,'${MATCH_START}','${MATCH_END}','…',24) AS text
              FROM line_search CROSS JOIN lines l ON l.id=line_search.rowid
              WHERE line_search MATCH @match AND +line_search.rowid IN (SELECT value FROM json_each(@ids))`,
  ).all({ match, ids: JSON.stringify(ids) }) as {
    id: number;
    author: string | null;
    text: string;
  }[];
  return new Map(
    lines.map(({ id, author, text }) => [
      id,
      { ...(author !== null ? { author } : {}), text: headOf(text, LINE_CHARS) },
    ]),
  );
}

const search =
  ({ prepare: q, read }: Kit) =>
  (query: string, { project, from = 0 }: { project?: string; from?: number } = {}) =>
    read((): Result.Result<{ found: Found[]; next?: number }, ProjectNotFound> => {
      if (project && !rows.project(q, project))
        return Result.fail(new ProjectNotFound({ id: project }));
      const match = prefixes(query);
      const found = matching(q, match, { project, from });
      const places = found
        .slice(0, FOUND_PAGE)
        .map((row) => ({ row, ids: JSON.parse(row.lines) as number[] }));
      const lines = marked(
        q,
        match,
        places.flatMap(({ ids }) => ids),
      );
      return Result.succeed({
        found: places.map(({ row, ids }) => ({
          project: row.project,
          ...placeOf(row),
          lines: ids.flatMap((id) => lines.get(id) ?? []),
        })),
        ...(found.length > FOUND_PAGE ? { next: from + FOUND_PAGE } : {}),
      });
    }).pipe(Effect.flatMap(Effect.fromResult));

export const linesOf = (kit: Kit) => ({
  index: index(kit),
  reindex: reindex(kit),
  findProjects: findProjects(kit),
  search: search(kit),
});
