// Every way Projects refuses: each failure's fields are what its site knows,
// and its class owns the words. A person reads `message` and `guidance`; an
// agent reads `agentGuidance` where its step isn't the person's.
import { CodedError } from "@matter/sdk";
import * as Schema from "effect/Schema";
import { GLUONS_PER_PROJECT, ITEMS_PER_PROJECT } from "../public/limits.js";

export {
  MessageInvalid,
  ProjectDeleting,
  ProjectInboxRateLimit,
  ProjectNotFound,
  ProjectsReadFailed,
  ProjectsWriteFailed,
  QuarkCallerRequired,
} from "../public/errors.js";

const FIND_AGAIN = "Find it again with matter_projects_find.";

// Storage

export class ProjectsOpenFailed extends CodedError<ProjectsOpenFailed>()("PROJECTS_OPEN_FAILED", {
  fields: { file: Schema.String, cause: Schema.Defect() },
  message: "Projects couldn't open its data.",
  guidance: "Ask an agent to look into it.",
  agentGuidance:
    "Read the cause in Projects' log and look at a copy of `file`; Projects will not replace the person's data.",
}) {}

export const unsupportedSchema = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("noncanonical"), version: Schema.Literal(6) }),
  Schema.Struct({ kind: Schema.Literal("unknown"), version: Schema.Int }),
]);
export class ProjectsFormatUnsupported extends CodedError<ProjectsFormatUnsupported>()(
  "PROJECTS_FORMAT_UNSUPPORTED",
  {
    fields: { file: Schema.String, format: unsupportedSchema },
    message: "Projects' saved data doesn't match this version and isn't converted.",
  },
) {
  get guidance() {
    return "Remove Projects with “Also delete its data” selected, then install it again to start with empty data.";
  }
  get agentGuidance() {
    return `Projects left the data in ${this.file} and any existing WAL as it was; SQLite may create or change its own -wal and -shm files. Remove Projects with "Also delete its data" selected, then install it again to start with empty data.`;
  }
}

// What isn't there any more

export class ConversationNotFound extends CodedError<ConversationNotFound>()(
  "CONVERSATION_NOT_FOUND",
  {
    fields: { id: Schema.String },
    message: "That conversation isn't there any more.",
    agentGuidance: FIND_AGAIN,
  },
) {}
export class ChatNotFound extends CodedError<ChatNotFound>()("CHAT_NOT_FOUND", {
  fields: { id: Schema.String },
  message: "That chat isn't there any more.",
  agentGuidance: FIND_AGAIN,
}) {}
/** `agent`: the one a call names, or the caller itself, which Projects no longer has. */
export class AgentNotFound extends CodedError<AgentNotFound>()("AGENT_NOT_FOUND", {
  fields: { agent: Schema.Literals(["named", "caller"]) },
  message: ({ agent }) =>
    agent === "caller" ? "Projects no longer has you." : "Projects no longer has that agent.",
}) {
  get agentGuidance() {
    return this.agent === "caller" ? "Your chat or project was deleted." : FIND_AGAIN;
  }
}
export class ProjectPlaceGone extends CodedError<ProjectPlaceGone>()("PROJECT_PLACE_GONE", {
  message: "That place in the list has changed.",
  guidance: "Look at the sidebar and move it again.",
}) {}
export class SectionGone extends CodedError<SectionGone>()("SECTION_GONE", {
  message: "That section is gone.",
  guidance: "Look at the sidebar again.",
}) {}
export class ItemGone extends CodedError<ItemGone>()("ITEM_GONE", {
  message: "That file or link was already removed.",
}) {}
export class GluonGone extends CodedError<GluonGone>()("GLUON_GONE", {
  message: "The project doesn't hold that gluon.",
  agentGuidance: "Read the project's gluons again with matter_projects_read_project.",
}) {}

// What a project holds

export class SectionNameTaken extends CodedError<SectionNameTaken>()("SECTION_NAME_TAKEN", {
  fields: { taken: Schema.String },
  message: ({ taken }) => `There is a section named ${taken} already.`,
  guidance: "Choose another name.",
}) {}
export class ItemLimit extends CodedError<ItemLimit>()("ITEM_LIMIT", {
  message: `This project already has ${ITEMS_PER_PROJECT} files and links.`,
  guidance: "Remove one before adding another.",
}) {}
export class ItemFileMissing extends CodedError<ItemFileMissing>()("ITEM_FILE_MISSING", {
  fields: { path: Schema.String },
  message: "That file isn't there.",
  guidance: "Choose it again.",
  agentGuidance: "Give the file's absolute path, as it is on this computer.",
}) {}
export class GluonLimit extends CodedError<GluonLimit>()("GLUON_LIMIT", {
  message: `This project already holds ${GLUONS_PER_PROJECT} gluons.`,
  guidance: "Remove one before adding another.",
}) {}
export class GluonsInvalid extends CodedError<GluonsInvalid>()("GLUONS_INVALID", {
  message: "That list of gluons isn't valid.",
  agentGuidance: `Give each gluon once, at most ${GLUONS_PER_PROJECT}, as matter_gluons answers them.`,
}) {}

// What goes, or works

export class ChatDeleting extends CodedError<ChatDeleting>()("CHAT_DELETING", {
  message: "That chat is being deleted.",
  agentGuidance: "A deletion that failed shows on the chat, for the person's Delete again.",
}) {}
/** Archived only at rest: deleting stops what works, archiving doesn't. */
export class ChatWorking extends CodedError<ChatWorking>()("CHAT_WORKING", {
  message: "This chat is working.",
  guidance: "Archive it once it's done.",
}) {}
export class ForkNotMade extends CodedError<ForkNotMade>()("FORK_NOT_MADE", {
  message: "Matter couldn't start the new chat.",
  guidance: "Try again, or delete this chat.",
}) {}
export class DeletionChanged extends CodedError<DeletionChanged>()("DELETION_CHANGED", {
  message: "What that would delete changed while the person decided, so nothing went.",
  agentGuidance: "Ask again if it should still go.",
}) {}

// Who calls

export class CallerUnknown extends CodedError<CallerUnknown>()("CALLER_UNKNOWN", {
  message: "Projects doesn't know who you are.",
  agentGuidance: "Ask Matter's agent to do this for the person.",
}) {}
/** An agent named its own conversation to message: refused to every agent
 * alike, as its words would only wake it, spending that conversation's turns. */
export class OwnConversation extends CodedError<OwnConversation>()("OWN_CONVERSATION", {
  message: "Your own words would only wake you, spending this conversation's turns.",
  agentGuidance: "Go on in this turn, or say it to the person here.",
}) {}
/** An agent asked to delete the chat or project it runs in, which would stop it mid-call. */
export class RunsThere extends CodedError<RunsThere>()("RUNS_THERE", {
  fields: { where: Schema.Literals(["chat", "project"]) },
  message: ({ where }) => `You run in that ${where}, so deleting it would stop you mid-call.`,
  agentGuidance: "Ask the person to delete it in Projects, or an agent outside it.",
}) {}

// What an agent asked for

export class MessageTooLong extends CodedError<MessageTooLong>()("MESSAGE_TOO_LONG", {
  /** Where the lines before the one too long end, for `read`'s `before`. */
  fields: { before: Schema.optionalKey(Schema.Finite) },
  message: "That message is longer than one answer holds.",
  agentGuidance:
    "Ask whoever wrote it to put it in a file in the project's folder, and read that; `before` in detail reads what came before it.",
}) {}
