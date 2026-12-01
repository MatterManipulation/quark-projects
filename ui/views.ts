import { defineViews } from "@matter/sdk/window";
import * as Schema from "effect/Schema";

const id = Schema.String.check(Schema.isPattern(/^[a-z0-9]{1,24}$/));

export const views = defineViews({
  projects: {
    title: "Projects",
    params: Schema.Struct({
      project: Schema.optionalKey(id),
      chat: Schema.optionalKey(id),
      find: Schema.optionalKey(Schema.String.check(Schema.isMaxCodePoints(200))),
      new: Schema.optionalKey(Schema.Literal(true)),
    }),
  },
  project: { title: "Project", gluon: { place: "projects", param: "project" } },
});
