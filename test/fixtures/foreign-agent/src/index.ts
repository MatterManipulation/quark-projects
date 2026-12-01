import { defineService } from "@matter/sdk";
import { Agents, defineQuark, implement } from "@matter/sdk/backend";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

export const Foreign = defineService("foreign", {
  open: {
    input: { key: Schema.String, folder: Schema.String },
    tool: { title: "Open foreign agent", description: "Opens a scripted foreign agent." },
  },
});
export default defineQuark({
  services: [Foreign],
  start: Effect.succeed([
    implement(Foreign, {
      open: Effect.fn(function* ({ key, folder }) {
        yield* Agents.open({ key, name: "Foreign", folder, engine: "claude" });
      }),
    }),
  ]),
});
