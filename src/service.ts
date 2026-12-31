import { defineCommands, defineService, GenerateFailure } from "@matter/sdk";
import * as Schema from "effect/Schema";
import { views } from "../ui/views.js";
import * as E from "./errors.js";
import { agentStatusSchema } from "./journals.js";
import {
  agentNameSchema,
  chatSchema,
  conversationRefSchema,
  engineSchema,
  given,
  givenItemSchema,
  gluonRefSchema,
  gluonsSchema,
  INSTRUCTIONS_CHARS,
  ITEMS_AT_ONCE,
  idSchema,
  instructionsSchema,
  itemSchema,
  keptAsSchema,
  MESSAGE_CHARS,
  NAME_CHARS,
  projectNameSchema,
  projectSchema,
  railedSchema,
  sectionNameSchema,
  storeSchema,
  titleSchema,
} from "./model.js";
import { problemSchema } from "./problem.js";

/** A conversation the window's search found, as it reads it. */
export type Found = (typeof projectsService.search.output.Type)["found"][number];

// What a caller gives is trimmed as it is read (`given`): names, titles,
// instructions, a message's words, what to find.
const words = given(Schema.NonEmptyString, MESSAGE_CHARS);
/** What to find, in characters. */
const QUERY_CHARS = 200;
const query = given(Schema.NonEmptyString, QUERY_CHARS);
const projectName = given(projectNameSchema, NAME_CHARS);
const agentName = given(agentNameSchema, NAME_CHARS);
const title = given(titleSchema, NAME_CHARS);
const sectionName = given(sectionNameSchema, NAME_CHARS);
const instructions = given(instructionsSchema, INSTRUCTIONS_CHARS, { empty: true });

/** Past three answers waiting, a quick answer can wait four and a half minutes. */
const NAMING_WAIT = "5 minutes";

/** Reading or saving Projects' data failed. */
const storage = [E.ProjectsReadFailed, E.ProjectsWriteFailed] as const;
/** What getting a conversation's agent from Matter can fail with: the agent,
 * its chat or its project gone or going, a fork Matter hasn't made, or
 * recording what its journal says, which reads and saves its rows. */
const opening = [
  ...storage,
  E.AgentNotFound,
  E.ChatDeleting,
  E.ChatNotFound,
  E.ConversationNotFound,
  E.ForkNotMade,
  E.ProjectDeleting,
  E.ProjectNotFound,
] as const;
/** A tool's caller Projects can't place: one it no longer has, or doesn't know. */
const caller = [E.AgentNotFound, E.CallerUnknown] as const;

const liveSchema = Schema.Struct({
  ready: Schema.Boolean,
  agents: Schema.Record(
    Schema.String,
    Schema.Struct({
      status: Schema.optionalKey(agentStatusSchema),
      problem: Schema.optionalKey(problemSchema),
      answer: Schema.optionalKey(Schema.Struct({ text: Schema.String, at: Schema.Finite })),
    }),
  ),
});

export type LiveState = typeof liveSchema.Type;
export type AgentLive = LiveState["agents"][string];

const project = { project: idSchema };
const conversation = { conversation: idSchema };
const chat = { chat: idSchema };
const section = { section: idSchema };

/** An engine Matter offers a new project's main agent: its name, and the limits the person meets. */
export const offeredEngineSchema = Schema.Struct({
  id: engineSchema,
  name: Schema.String,
  fork: Schema.Literals(["anywhere", "same-folder", "none"]),
  asksEveryTime: Schema.Boolean,
});
export type OfferedEngine = typeof offeredEngineSchema.Type;

export const projectsService = defineService("workspace", {
  state: storeSchema,
  /** What each agent is doing, live. */
  live: liveSchema,
  /** A project and its main agent, as the person named it, made on `engine`,
   * or without one on the person's default, then named by it unless
   * `mainName` names it; in the section of that name, made if there is none. */
  createProject: {
    errors: [...opening],
    input: {
      name: projectName,
      mainName: Schema.optionalKey(agentName),
      folder: Schema.String.check(Schema.isMinLength(1)).check(Schema.isMaxCodePoints(4_096)),
      engine: Schema.optionalKey(engineSchema),
      instructions: instructions,
      section: Schema.optionalKey(sectionName),
    },
    output: projectSchema,
  },
  /** Moves a project in one step: into the section of that name, made if there
   * is none, or out of any, and before `before`, one of that group's, or at its end. */
  moveProject: {
    errors: [...storage, E.ProjectNotFound, E.ProjectPlaceGone],
    input: {
      ...project,
      section: Schema.NullOr(sectionName),
      before: Schema.NullOr(idSchema),
    },
  },
  /** Renames a section; refused onto another's name. */
  renameSection: {
    errors: [...storage, E.SectionGone, E.SectionNameTaken],
    input: { ...section, name: sectionName },
  },
  /** Moves a section past its neighbour. */
  moveSection: {
    errors: [...storage, E.SectionGone],
    input: { ...section, direction: Schema.Literals(["up", "down"]) },
  },
  /** Edits a project in one step: its name, its main agent's and its section by
   * name, made if there is none: every agent of it takes them before its next prompt. */
  editProject: {
    errors: [...storage, E.ProjectNotFound],
    input: {
      ...project,
      name: projectName,
      mainName: agentName,
      section: Schema.NullOr(sectionName),
    },
  },
  /** The person's instructions, which every agent of the project takes before its next prompt. */
  setInstructions: {
    errors: [...storage, E.ProjectNotFound],
    input: { ...project, instructions: instructions },
  },
  deleteProject: {
    errors: [...storage, E.ProjectDeleting, E.ProjectNotFound],
    input: project,
  },
  /** Files and links the project's agents are pointed to: the same address again takes its new title. */
  addItems: {
    errors: [...storage, E.ItemFileMissing, E.ItemLimit, E.ProjectNotFound],
    input: {
      ...project,
      items: Schema.Array(givenItemSchema).check(Schema.isMaxLength(ITEMS_AT_ONCE)),
    },
  },
  removeItem: {
    errors: [...storage, E.ItemGone, E.ProjectNotFound],
    input: { ...project, item: givenItemSchema },
  },
  /** The project's gluons, the whole list as the person's window shows it, in
   * their order: every agent of the project takes them before its next prompt. */
  setGluons: {
    errors: [...storage, E.GluonLimit, E.GluonsInvalid, E.ProjectNotFound],
    input: { ...project, gluons: Schema.Array(gluonRefSchema) },
  },
  /** What waits for a conversation's agent goes, its budget of automatic turns full again. */
  continue: {
    errors: [...storage, E.ConversationNotFound],
    input: conversation,
  },
  /** Try again: a conversation's agent opens, and what waits for it goes. */
  retry: {
    errors: [...opening],
    input: conversation,
  },
  /** A new chat in the project, or the untitled one it has. */
  startChat: {
    errors: [...opening],
    input: project,
    output: chatSchema,
  },
  renameChat: {
    errors: [...opening],
    input: { ...chat, title: title },
  },
  // Generate name: the person's Quick answers model's name for a chat (from
  // its conversation), a project (its folder, instructions and main
  // conversation) or a section (its projects), kept by its rename.
  nameChat: {
    errors: [...opening, ...GenerateFailure.members],
    input: chat,
    output: Schema.String,
    timeout: NAMING_WAIT,
  },
  nameProject: {
    errors: [...opening, ...GenerateFailure.members],
    input: project,
    output: Schema.String,
    timeout: NAMING_WAIT,
  },
  nameSection: {
    errors: [...storage, E.SectionGone, ...GenerateFailure.members],
    input: section,
    output: Schema.String,
    timeout: NAMING_WAIT,
  },

  deleteChat: {
    errors: [...storage, E.ChatNotFound, E.ChatDeleting],
    input: chat,
  },
  /** Opens a conversation, a project's main one or a chat, for its window to draw. */
  openConversation: {
    errors: [...opening],
    input: conversation,
  },

  keep: {
    errors: [...storage, E.ChatNotFound, E.ChatWorking],
    input: { item: railedSchema, as: Schema.NullOr(keptAsSchema) },
  },
  /** The engines a new project's main agent can start on now, as Matter offers them. */
  engines: { output: Schema.Array(offeredEngineSchema) },

  search: {
    errors: [E.ProjectsReadFailed, E.ProjectNotFound],
    input: {
      query,
    },
    output: Schema.Struct({
      found: Schema.Array(
        Schema.Struct({
          project: Schema.String,
          chat: Schema.optionalKey(Schema.String),

          title: Schema.optionalKey(Schema.String),
          lines: Schema.Array(
            Schema.Struct({ text: Schema.String, author: Schema.optionalKey(Schema.String) }),
          ),
        }),
      ),
      more: Schema.Boolean,
    }),
  },
});
/** The service as its implementation and its window's client see it. */
const LONGEST = 3_600_000;
/** How a conversation stands, for an agent (`standsAs`). */
const state = Schema.optionalKey(Schema.String);
const foundSchema = Schema.Struct({
  project: Schema.String,
  chat: Schema.optionalKey(Schema.String),

  title: Schema.optionalKey(Schema.String),
  lines: Schema.Array(Schema.Struct({ text: Schema.String, from: Schema.String })),
});
const writtenSchema = Schema.Struct({
  message: Schema.String,
  held: Schema.Boolean.annotate({
    description:
      "It counts toward the receiver's automatic messages; true: they ran out, so it waits for the person.",
  }),
  state,
});
const editedSchema = Schema.Struct({
  name: Schema.String,
  mainName: Schema.String,
  section: Schema.NullOr(Schema.String),
  replaced: Schema.optionalKey(Schema.String),
});
export const projectTools = defineService("tools", {
  createProject: {
    errors: [...opening],
    output: Schema.Struct({ id: idSchema }),
    tool: {
      title: "Create a project",
      describes: true,
      description:
        "Creates a project with its folder and main agent, refusing an unavailable engine before making it. Returns its ID.",
    },
    input: {
      name: projectName,
      mainName: given(agentNameSchema, NAME_CHARS, {
        description: "The main agent's name, as the person chose it.",
      }),
      folder: Schema.String.check(Schema.isMinLength(1))
        .check(Schema.isMaxCodePoints(4_096))
        .annotate({ description: "An existing folder; ~/ starts at your home." }),
      engine: Schema.optionalKey(
        engineSchema.annotate({
          description: "The agent the main agent runs on; left out, the person's default.",
        }),
      ),
      instructions: Schema.optionalKey(
        given(instructionsSchema, INSTRUCTIONS_CHARS, {
          empty: true,
          description: "A first version of the person's rules for it.",
        }),
      ),
    },
  },
  find: {
    errors: [E.ProjectsReadFailed, E.ConversationNotFound, E.ProjectNotFound],
    output: Schema.Union([
      Schema.Struct({
        projects: Schema.Array(
          Schema.Struct({
            id: idSchema,
            name: Schema.String,
            states: Schema.optionalKey(
              Schema.Array(
                Schema.Struct({
                  chat: Schema.optionalKey(idSchema),
                  title: Schema.String,
                  state: Schema.String,
                }),
              ),
            ),
          }),
        ),
        next: Schema.optionalKey(Schema.Finite),
      }),
      Schema.Struct({ found: Schema.Array(foundSchema), next: Schema.optionalKey(Schema.Finite) }),
      Schema.Struct({
        conversations: Schema.Array(
          Schema.Struct({
            project: Schema.optionalKey(idSchema),
            chat: Schema.optionalKey(idSchema),

            title: Schema.String,
            state,
          }),
        ),
        next: Schema.optionalKey(Schema.Finite),
      }),
    ]),
    tool: {
      title: "Find projects and conversations",
      read: true,
      description:
        "Finds conversations by their words, a project's, or projects with every known `state`: at work, or needs the person and why. None: at rest, or maybe unknown until read if archived or the person last wrote over a day before Matter started.",
    },
    input: {
      project: Schema.optionalKey(
        idSchema.annotate({
          description: "Lists its conversations: its main one first, then its chats, newest first.",
        }),
      ),
      query: Schema.optionalKey(
        given(Schema.NonEmptyString, QUERY_CHARS, {
          description:
            "Finds conversations whose words start with every word given, across projects or in `project`, with the lines that matched.",
        }),
      ),
      from: Schema.optionalKey(
        Schema.Finite.check(Schema.isInt())
          .check(Schema.isGreaterThanOrEqualTo(0))
          .annotate({ description: "Where a page starts: the answer's `next`." }),
      ),
    },
  },
  read: {
    errors: [...opening, E.MessageTooLong],
    output: Schema.Struct({
      lines: Schema.Array(Schema.Struct({ from: Schema.String, text: Schema.String })),
      before: Schema.optionalKey(Schema.Finite),
      state,
    }),
    tool: {
      title: "Read a conversation",
      read: true,
      description:
        "Reads a project's conversation, newest last, a page of whole messages at a time. `state`: at work, or needs the person and why; none, at rest.",
    },
    input: {
      conversation: conversationRefSchema.annotate({
        description: "`{project}` for its main conversation, `{chat}`, by ID.",
      }),
      before: Schema.optionalKey(
        Schema.Finite.check(Schema.isInt())
          .check(Schema.isGreaterThanOrEqualTo(1))
          .annotate({ description: "Reads the lines before a page: the answer's `before`." }),
      ),
    },
  },
  readProject: {
    errors: [...storage, E.ProjectNotFound, E.ConversationNotFound],
    output: Schema.Struct({
      name: Schema.optionalKey(Schema.String),
      mainName: Schema.optionalKey(Schema.String),
      folder: Schema.optionalKey(Schema.String),
      section: Schema.optionalKey(Schema.NullOr(Schema.String)),
      instructions: Schema.String,
      items: Schema.Array(itemSchema),
      gluons: gluonsSchema,
      next: Schema.optionalKey(Schema.Finite),
    }),
    tool: {
      title: "Read a project",
      read: true,
      description:
        "Reads a project's names, folder, section, instructions (the person's rules for it), files, links and gluons.",
    },
    input: {
      ...project,
      from: Schema.optionalKey(
        Schema.Finite.check(Schema.isInt()).check(Schema.isGreaterThanOrEqualTo(0)).annotate({
          description:
            "The answer's `next`, when the project runs past one answer: its instructions go on where they stopped, then its files, links and gluons.",
        }),
      ),
    },
  },
  item: {
    errors: [...storage, E.ProjectNotFound, E.ItemFileMissing, E.ItemLimit, E.ItemGone],
    output: Schema.Struct({ items: Schema.Array(itemSchema) }),
    tool: {
      title: "Add or remove a file or link",
      describes: true,
      description:
        "Adds a file or link to a project, or removes one. Every agent of the project has them as lines in its instructions from its next prompt.",
    },
    input: {
      project: idSchema,
      item: givenItemSchema.annotate({
        description:
          "A file, by absolute path, or a link; the same address again takes its new title.",
      }),
      remove: Schema.optionalKey(
        Schema.Literal(true).annotate({ description: "Takes `item` off instead." }),
      ),
    },
  },
  gluon: {
    errors: [...storage, E.ProjectNotFound, E.GluonsInvalid, E.GluonLimit, E.GluonGone],
    output: Schema.Struct({ gluons: gluonsSchema }),
    tool: {
      title: "Add or remove a gluon",
      describes: true,
      description:
        "Adds a live item of another quark to a project, or removes one. Holding one grants nothing: read it with its own quark's tools.",
    },
    input: {
      project: idSchema,
      gluon: gluonRefSchema.annotate({
        description:
          "One as matter_gluons answers it, added after those held: every agent of the project has them in its instructions from its next prompt.",
      }),
      remove: Schema.optionalKey(
        Schema.Literal(true).annotate({ description: "Takes `gluon` off instead." }),
      ),
    },
  },
  startChat: {
    errors: [...opening],
    output: Schema.Struct({ chat: idSchema }),
    tool: {
      title: "Start a chat",
      describes: true,
      description:
        "Starts a chat in a project, on its main agent's engine. Returns its ID; write to it with matter_projects_message.",
    },
    input: {
      project: idSchema,
      title: given(titleSchema, NAME_CHARS, {
        description: "Its title in the project's sidebar.",
      }),
    },
  },
  renameChat: {
    errors: [...opening],
    tool: { title: "Rename a chat", describes: true, description: "Renames a project's chat." },
    input: { chat: idSchema, title },
  },
  editProject: {
    errors: [...storage, E.ProjectNotFound, E.ConversationNotFound],
    output: editedSchema,
    tool: {
      title: "Edit a project",
      describes: true,
      description:
        "Changes a project's name, its main agent's, its section or its instructions in one step, the rest staying. Its agents take the change from their next prompt.",
    },
    input: {
      project: idSchema,
      name: Schema.optionalKey(projectName),
      mainName: Schema.optionalKey(
        given(agentNameSchema, NAME_CHARS, { description: "The main agent's name." }),
      ),
      section: Schema.optionalKey(
        Schema.NullOr(sectionName).annotate({
          description: "A section's name, made if new, or null for none.",
        }),
      ),
      instructions: Schema.optionalKey(
        given(instructionsSchema, INSTRUCTIONS_CHARS, {
          empty: true,
          description:
            "The whole new text, which the person sees in the project's panel at once; the answer's `replaced` holds the old.",
        }),
      ),
    },
    // It commits before its agents are got again: the text it replaced is in its answer alone.
    timeout: LONGEST,
  },
  delete: {
    errors: [
      ...caller,
      ...storage,
      E.ProjectNotFound,
      E.ChatNotFound,
      E.RunsThere,
      E.ProjectDeleting,
      E.ChatDeleting,
      E.DeletionChanged,
    ],
    output: Schema.Struct({ deleted: conversationRefSchema }),
    tool: {
      title: "Delete a project or chat",
      asks: true,
      destructive: true,
      description:
        "Asks the person on a card before deleting a project or chat, naming what work deletion stops. Never the chat or project you run in.",
    },
    input: {
      target: conversationRefSchema.annotate({
        description: "`{project}`: the whole project, its folder staying; `{chat}`: a chat. By ID.",
      }),
    },
    // The person's time to decide doesn't count; a deletion they approved goes on regardless.
    timeout: LONGEST,
  },
  message: {
    errors: [...caller, ...opening, E.MessageInvalid, E.OwnConversation],
    output: writtenSchema,
    tool: {
      title: "Message a project's agent",
      describes: true,
      description:
        "Writes, as you, to the agent of a project's conversation: into its turn while it works, else starting its next. Read its answer with matter_projects_read.",
    },
    input: {
      to: conversationRefSchema.annotate({
        description: "`{project}` for its main agent, `{chat}` for a chat's, by ID.",
      }),
      text: words,
    },
  },
});

export const commands = defineCommands({
  newProject: {
    title: "New project",
    keys: [],
    inFields: true,
    open: { view: views.projects, params: { new: true } },
  },
});
