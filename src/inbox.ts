// Another quark's way to a project's main agent, as `@matter/projects` offers it.
import { Call, implement } from "@matter/sdk/backend";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Ref from "effect/Ref";
import { INBOX_MESSAGES, INBOX_WINDOW_MS } from "../public/limits.js";
import { projectInbox } from "../public/projects.js";
import { ProjectInboxRateLimit, QuarkCallerRequired } from "./errors.js";
import { writeToMain } from "./messages.js";
import { Store } from "./store.js";

export const inbox = Effect.gen(function* () {
  const store = yield* Store;
  /** When each quark's recent messages went, for the run. */
  const sent = yield* Ref.make<ReadonlyMap<string, readonly number[]>>(new Map());
  return implement(projectInbox.v1, {
    projects: () =>
      Effect.map(store.state.get, ({ projects }) => projects.map(({ id, name }) => ({ id, name }))),
    tell: Effect.fn(function* ({ project, text }) {
      const { caller } = yield* Call;
      if (caller.kind !== "quark") return yield* new QuarkCallerRequired();
      const at = yield* Clock.currentTimeMillis;
      const recent = ((yield* Ref.get(sent)).get(caller.quark) ?? []).filter(
        (each) => at - each < INBOX_WINDOW_MS,
      );
      const first = recent[0];
      if (recent.length >= INBOX_MESSAGES && first !== undefined)
        return yield* new ProjectInboxRateLimit({ retryAt: first + INBOX_WINDOW_MS });
      const told = yield* writeToMain(project, { kind: "quark", title: caller.title }, text);
      yield* Ref.update(sent, (all) => new Map(all).set(caller.quark, [...recent, at]));
      return told;
    }),
  });
});
