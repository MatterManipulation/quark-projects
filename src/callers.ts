// Who calls a tool, as Matter stamped the call, never by what the caller
// says it is: who a message says wrote it, and where an agent runs.
import { Call } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import { AgentNotFound, CallerUnknown, RunsThere } from "./errors.js";
import type { ConversationRef } from "./model.js";
import { Store } from "./store.js";

/** The caller of the call a handler serves, with the agent Matter stamped
 * it from (`Call.agent`). One of Projects' own agents is known by Matter's
 * stamp alone (`Call.ownAgent`), and only when it calls directly. */
export const whoIs = Effect.gen(function* () {
  const call = yield* Call;
  const agent = call.agent;
  if (call.caller.kind !== "agent" || agent === undefined) return yield* new CallerUnknown();
  if (call.ownAgent === undefined) return { kind: "other" as const, agent };
  const owner = yield* (yield* Store).owner(call.ownAgent);
  if (!owner) return yield* new AgentNotFound({ agent: "caller" });
  return { ...owner, agent };
});
export type Who = Effect.Success<typeof whoIs>;

/** Refused for an agent deleting the chat or project it runs in: deleting
 * it would stop the agent before its call could answer. */
export const notWhereItRuns = (who: Who, target: ConversationRef) => {
  if (who.kind !== "conversation") return Effect.void;
  const { id, project } = who.conversation;
  if ("chat" in target && target.chat === id) return Effect.fail(new RunsThere({ where: "chat" }));
  if ("project" in target && target.project === project)
    return Effect.fail(new RunsThere({ where: "project" }));
  return Effect.void;
};
