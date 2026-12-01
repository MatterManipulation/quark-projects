import { Quark, State } from "@matter/sdk/backend";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { projectsService } from "./service.js";
import { conversationsOf } from "./store/conversations.js";
import { makeKit, makeReader } from "./store/kit.js";
import { linesOf } from "./store/lines.js";
import { outboxOf } from "./store/outbox.js";
import { projectsOf } from "./store/projects.js";
import * as rows from "./store/rows.js";
import { openDatabase } from "./store/schema.js";

export type { Owner } from "./store/conversations.js";
export type { Waiting } from "./store/outbox.js";

const make = Effect.gen(function* () {
  const { db, file } = yield* openDatabase((yield* Quark).dataDir);
  const reader = makeReader(db, file);
  const initial = yield* reader.read(() => rows.snapshot(reader.prepare));
  const state = yield* State.memory(projectsService.state, initial);
  const kit = makeKit(db, file, reader, state);
  return {
    /** What the window reads: this store's rows as last committed. */
    state,
    ...projectsOf(kit),
    ...conversationsOf(kit),
    ...outboxOf(kit),
    ...linesOf(kit),
  };
});

export class Store extends Context.Service<Store, Effect.Success<typeof make>>()(
  "@matter/projects/Store",
) {
  static readonly layer = Layer.effect(Store, make);
}
