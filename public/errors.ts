// The failures another quark can meet through `@matter/projects`.
import { CodedError } from "@matter/sdk";
import * as Schema from "effect/Schema";
import { INBOX_MESSAGES } from "./limits.js";

export class ProjectNotFound extends CodedError<ProjectNotFound>()("PROJECT_NOT_FOUND", {
  fields: { id: Schema.String },
  message: "That project isn't there any more.",
  agentGuidance: "Find it again with matter_projects_find.",
}) {}
export class ProjectDeleting extends CodedError<ProjectDeleting>()("PROJECT_DELETING", {
  message: "That project is being deleted.",
}) {}
export class MessageInvalid extends CodedError<MessageInvalid>()("MESSAGE_INVALID", {
  /** How many characters this writer's words may be; none when there were no words. */
  fields: { room: Schema.Int },
  message: ({ room }) =>
    room === 0 ? "A message needs words." : `At most ${room} characters from this writer.`,
}) {}
export class ProjectInboxRateLimit extends CodedError<ProjectInboxRateLimit>()(
  "PROJECT_INBOX_RATE_LIMIT",
  {
    fields: { retryAt: Schema.Finite },
    message: `This quark has sent ${INBOX_MESSAGES} messages in a minute.`,
    agentGuidance: "Try again after retryAt.",
  },
) {}
export class QuarkCallerRequired extends CodedError<QuarkCallerRequired>()(
  "QUARK_CALLER_REQUIRED",
  {
    message: "Only another quark can use this inbox.",
    agentGuidance: "Write to the project's main agent with matter_projects_message.",
  },
) {}

const storage = {
  fields: { file: Schema.String, cause: Schema.Defect() },
  guidance: "Ask an agent to look into it.",
  agentGuidance:
    "Read the cause in Projects' log and look at a copy of `file`; Projects will not replace the person's data.",
};
export class ProjectsReadFailed extends CodedError<ProjectsReadFailed>()("PROJECTS_READ_FAILED", {
  ...storage,
  message: "Projects couldn't read its data.",
}) {}
export class ProjectsWriteFailed extends CodedError<ProjectsWriteFailed>()(
  "PROJECTS_WRITE_FAILED",
  { ...storage, message: "Projects couldn't save the change." },
) {}
