// Projects, the sections the person groups them in, and what each holds for
// its agents: files, links and gluons.
import type { GluonRef } from "@matter/sdk";
import * as Equal from "effect/Equal";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import {
  GluonsInvalid,
  ItemGone,
  ProjectNotFound,
  ProjectPlaceGone,
  SectionGone,
  SectionNameTaken,
} from "../errors.js";
import {
  AUTOMATIC_TURNS,
  addressOf,
  type Conversation,
  gluonsSchema,
  ITEMS_PER_PROJECT,
  type Item,
  type Project,
  type Section,
} from "../model.js";
import { done, found, type Kit } from "./kit.js";
import * as rows from "./rows.js";

const fail = Result.fail;
const missing = (id: string) => fail(new ProjectNotFound({ id }));

/** A conversation's row as it is made: a project's main one, titled by the
 * main agent's name, or a chat. */
export function insertConversation(
  q: rows.Prepare,
  project: string,
  conversation: Pick<Conversation, "id" | "key" | "name" | "engine">,
  main: boolean,
  at: number,
) {
  q(
    "INSERT INTO conversations(id,project,key,name,engine,main,titled,budget,person_at,at) VALUES(?,?,?,?,?,?,?,?,0,?)",
  ).run(
    conversation.id,
    project,
    conversation.key,
    conversation.name,
    conversation.engine,
    main ? 1 : 0,
    main ? 1 : 0,
    AUTOMATIC_TURNS,
    at,
  );
}

// How a project is placed: its section and its position.

/** The section SQLite will match, including its NOCASE handling of NUL. */
function sectionNamed(q: rows.Prepare, name: string): Section | undefined {
  return q("SELECT id,name FROM sections WHERE name=?").get(name) as Section | undefined;
}

/** Puts a project in the section of that name, or in none: the one way a
 * project's section is set. None has the name: it takes `section`'s ID and
 * goes last. The one it leaves goes, if it was the last there (a trigger). */
function setSection(q: rows.Prepare, project: string, section: Section | null) {
  if (!section) return void q("UPDATE projects SET section=NULL WHERE id=?").run(project);
  q(
    "INSERT INTO sections(id,name,position) VALUES(?,?,(SELECT coalesce(max(position),-1)+1 FROM sections)) ON CONFLICT(name) DO NOTHING",
  ).run(section.id, section.name);
  const named = sectionNamed(q, section.name);
  if (!named) throw new Error("The section just inserted is missing");
  q("UPDATE projects SET section=? WHERE id=?").run(named.id, project);
}
/** Sends a project to its group's end: after every project is after its group's. */
const toEnd = (q: rows.Prepare, project: string) =>
  q("UPDATE projects SET position=(SELECT max(position)+1 FROM projects) WHERE id=?").run(project);

// A project's own row.

const project =
  ({ prepare: q, read }: Kit) =>
  (id: string) =>
    found(
      read(() => rows.project(q, id)),
      () => new ProjectNotFound({ id }),
    );
/** The name of the section the project is in: null in none. */
const sectionOf =
  ({ prepare: q, read }: Kit) =>
  (project: string) =>
    read(
      () =>
        (q("SELECT s.name FROM projects p JOIN sections s ON s.id=p.section WHERE p.id=?")
          .pluck()
          .get(project) as string | undefined) ?? null,
    );
/** A project, and its main conversation with the main agent as the person
 * named it, in `section` when the person chose one. */
const createProject =
  ({ prepare: q, write }: Kit) =>
  (
    project: Pick<Project, "id" | "name" | "folder" | "instructions">,
    main: Pick<Conversation, "id" | "key" | "name" | "engine">,
    at: number,
    section?: Section,
  ) =>
    write(() => {
      q(
        "INSERT INTO projects(id,name,folder,instructions,at,position) VALUES(?,?,?,?,?,(SELECT coalesce(max(position),-1)+1 FROM projects))",
      ).run(project.id, project.name, project.folder, project.instructions, at);
      insertConversation(q, project.id, main, true, at);
      if (section) setSection(q, project.id, section);
      return done(undefined, { project: project.id });
    });
/** Moves a project, in one step: into the section of that name or out of any,
 * then before `before`, one of the group it lands in, or at that group's end. */
const moveProject =
  ({ prepare: q, write }: Kit) =>
  (project: string, section: Section | null, before: string | null) =>
    write(() => {
      if (!rows.project(q, project)) return missing(project);
      setSection(q, project, section);
      if (before === null) {
        toEnd(q, project);
        return done(undefined, "order");
      }
      const at = q(
        "SELECT position FROM projects WHERE id=? AND id!=? AND section IS (SELECT section FROM projects WHERE id=?)",
      )
        .pluck()
        .get(before, project, project) as number | undefined;
      if (at === undefined) return fail(new ProjectPlaceGone());
      // Positions stay unique at every step, so those from there on go out of
      // reach of all, then come back one further, leaving `at` free.
      const reach = q("SELECT max(position)+2 FROM projects").pluck().get() as number;
      q("UPDATE projects SET position=position+? WHERE position>=?").run(reach, at);
      q("UPDATE projects SET position=position-?+1 WHERE position>=?").run(reach, reach);
      q("UPDATE projects SET position=? WHERE id=?").run(at, project);
      return done(undefined, "order");
    });
/** Edits a project, in one step: its name, its main agent's, its instructions,
 * and its section, whose end it goes to if that changes. What `edit` leaves out
 * stays. Answers the instructions it replaced, when it did, and whether what
 * its agents are told changed: they are told no section. */
const editProject =
  ({ prepare: q, write }: Kit) =>
  (
    id: string,
    edit: { name?: string; mainName?: string; instructions?: string; section?: Section | null },
  ) =>
    write(() => {
      const was = rows.project(q, id);
      const wasNamed = was && rows.conversation(q, was.conversation)?.name;
      if (!was || wasNamed === undefined) return missing(id);
      const { name = was.name, mainName = wasNamed, instructions = was.instructions } = edit;
      q("UPDATE projects SET name=?, instructions=? WHERE id=?").run(name, instructions, id);
      q("UPDATE conversations SET name=? WHERE project=? AND main=1").run(mainName, id);
      if (edit.section !== undefined) setSection(q, id, edit.section);
      if (rows.project(q, id)?.section !== was.section) toEnd(q, id);
      const replaced = instructions === was.instructions ? undefined : was.instructions;
      const told = replaced !== undefined || name !== was.name || mainName !== wasNamed;
      return done({ replaced, told }, { project: id });
    });
const deleteProject =
  ({ prepare: q, write }: Kit) =>
  (id: string) =>
    write(() =>
      q("DELETE FROM projects WHERE id=?").run(id).changes === 1
        ? done(undefined, { project: id })
        : missing(id),
    );

// The sections the person groups projects in.

/** Renames a section; refused, as the person must choose, onto another's name. */
const renameSection =
  ({ prepare: q, write }: Kit) =>
  (id: string, name: string) =>
    write(() => {
      const taken = q("SELECT name FROM sections WHERE name=? AND id!=?").pluck().get(name, id) as
        | string
        | undefined;
      if (taken) return fail(new SectionNameTaken({ taken }));
      if (q("UPDATE sections SET name=? WHERE id=?").run(name, id).changes !== 1)
        return fail(new SectionGone());
      return done(undefined, "sections");
    });
/** Moves a section past its neighbour; at the end, it stays. */
const moveSection =
  ({ prepare: q, write }: Kit) =>
  (id: string, direction: "up" | "down") =>
    write(() => {
      const at = q("SELECT position FROM sections WHERE id=?").pluck().get(id) as
        | number
        | undefined;
      if (at === undefined) return fail(new SectionGone());
      const past = q(
        direction === "up"
          ? "SELECT max(position) FROM sections WHERE position<?"
          : "SELECT min(position) FROM sections WHERE position>?",
      )
        .pluck()
        .get(at) as number | null;
      if (past === null) return done(undefined);
      // Positions stay unique at every step, so it steps aside first.
      q("UPDATE sections SET position=(SELECT max(position)+1 FROM sections) WHERE id=?").run(id);
      q("UPDATE sections SET position=? WHERE position=?").run(at, past);
      q("UPDATE sections SET position=? WHERE id=?").run(past, id);
      return done(undefined, "sections");
    });

// A project's files and links.

/** Keeps files and links, the same address again taking its new title.
 * Answers whether all fit: those that do are kept. */
const addItems =
  ({ prepare: q, write }: Kit) =>
  (project: string, items: readonly Item[]) =>
    write(() => {
      if (!rows.project(q, project)) return missing(project);
      let fits = true;
      for (const item of items) {
        const title = item.title ?? null;
        const retitled = q("UPDATE items SET title=? WHERE project=? AND kind=? AND address=?").run(
          title,
          project,
          item.kind,
          addressOf(item),
        ).changes;
        if (retitled) continue;
        const count = q("SELECT count(*) FROM items WHERE project=?")
          .pluck()
          .get(project) as number;
        if (count >= ITEMS_PER_PROJECT) {
          fits = false;
          continue;
        }
        q("INSERT INTO items(project,kind,address,title) VALUES(?,?,?,?)").run(
          project,
          item.kind,
          addressOf(item),
          title,
        );
      }
      return done(fits, { project });
    });
const removeItem =
  ({ prepare: q, write }: Kit) =>
  (project: string, item: Item) =>
    write(() => {
      if (!rows.project(q, project)) return missing(project);
      const removed = q("DELETE FROM items WHERE project=? AND kind=? AND address=?").run(
        project,
        item.kind,
        addressOf(item),
      ).changes;
      return removed === 1 ? done(undefined, { project }) : fail(new ItemGone());
    });

// The gluons a project holds.

/** Changes the gluons the project holds as `edit` makes them of those it
 * holds now, in one transaction, so no change saved meanwhile is written
 * over. Answers whether they changed. */
const changeGluons =
  ({ prepare: q, write }: Kit) =>
  <E>(
    project: string,
    edit: (held: readonly GluonRef[]) => Result.Result<readonly GluonRef[], E>,
  ) =>
    write(() => {
      const held = rows.project(q, project)?.gluons;
      if (!held) return missing(project);
      const edited = edit(held);
      if (Result.isFailure(edited)) return fail(edited.failure);
      if (Equal.equals(held, edited.success)) return done(false);
      const parsed = Schema.decodeUnknownResult(gluonsSchema, { onExcessProperty: "error" })(
        edited.success,
      );
      if (Result.isFailure(parsed)) return fail(new GluonsInvalid());
      q("UPDATE projects SET gluons=? WHERE id=?").run(JSON.stringify(parsed.success), project);
      return done(true, { project });
    });

export const projectsOf = (kit: Kit) => ({
  project: project(kit),
  sectionOf: sectionOf(kit),
  sectionNamed: (name: string) => kit.read(() => sectionNamed(kit.prepare, name)),
  createProject: createProject(kit),
  moveProject: moveProject(kit),
  editProject: editProject(kit),
  deleteProject: deleteProject(kit),
  renameSection: renameSection(kit),
  moveSection: moveSection(kit),
  addItems: addItems(kit),
  removeItem: removeItem(kit),
  changeGluons: changeGluons(kit),
});
