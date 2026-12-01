import { randomBytes } from "node:crypto";
import * as Effect from "effect/Effect";

/** A new ID of Projects' own: sixteen lowercase letters and digits (`idSchema`). */
export const newId = Effect.sync(() => randomBytes(8).toString("hex"));
