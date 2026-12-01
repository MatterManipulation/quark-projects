// Projects' inbox for other quarks, the `@matter/projects` contract.
// Another quark names `projectInbox.v1` in defineQuark's `uses` and yields it:
// `inbox.projects({})` lists the projects, and `inbox.tell({ project, text })`
// writes to one's main agent, saying which quark it's from, `INBOX_MESSAGES`
// times a minute (`PROJECT_INBOX_RATE_LIMIT` carries `retryAt`); `held` says
// the main agent's automatic messages ran out, so it waits for the person.
import { AGENT_MESSAGE_MAX, publicInterface } from "@matter/sdk";
import * as Schema from "effect/Schema";
import {
  MessageInvalid,
  ProjectDeleting,
  ProjectInboxRateLimit,
  ProjectNotFound,
  ProjectsReadFailed,
  ProjectsWriteFailed,
  QuarkCallerRequired,
} from "./errors.js";

export const projectInbox = publicInterface(
  { provider: "projects", name: "inbox" },
  {
    v1: {
      projects: {
        input: {},
        output: Schema.Array(Schema.Struct({ id: Schema.String, name: Schema.String })),
      },
      /** Writes `text` to the project's main agent, `INBOX_MESSAGES` a minute.
       * Matter shows it from Projects, which can't name another quark as a
       * message's writer, so it ends `From the "<your title>" quark.` for the
       * agent and the person to read. `held`: the main agent's automatic
       * messages ran out, so it waits for the person. Refused while the
       * project is being deleted. */
      tell: {
        errors: [
          ProjectNotFound,
          ProjectDeleting,
          MessageInvalid,
          ProjectInboxRateLimit,
          QuarkCallerRequired,
          ProjectsReadFailed,
          ProjectsWriteFailed,
        ],
        input: {
          project: Schema.String.check(Schema.isPattern(/^[a-z0-9]{1,24}$/)),
          // Trimmed as it is read, as an agent's or a person's words come.
          text: Schema.String.check(
            Schema.isMinLength(1),
            Schema.isMaxCodePoints(AGENT_MESSAGE_MAX),
          ).pipe(Schema.decodeTo(Schema.Trim), Schema.decodeTo(Schema.NonEmptyString)),
        },
        output: Schema.Struct({ message: Schema.String, held: Schema.Boolean }),
      },
    },
  },
);
/** The inbox as Projects implements it. */
export type ProjectInbox = typeof projectInbox.v1;
