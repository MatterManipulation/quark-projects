// A failure as the window shows it on an agent: its words, and what to do.
import * as Schema from "effect/Schema";

export const problemSchema = Schema.Struct({
  message: Schema.String,
  code: Schema.optionalKey(Schema.String),
  guidance: Schema.optionalKey(Schema.String),
});
export type Problem = typeof problemSchema.Type;

/** What a failure reads as there: a coded one's own words, else that something failed. */
export const problemOf = (error: unknown): Problem => {
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string"
  )
    return {
      message: error.message,
      ...("code" in error && typeof error.code === "string" ? { code: error.code } : {}),
      ...("guidance" in error && typeof error.guidance === "string"
        ? { guidance: error.guidance }
        : {}),
    };
  return { message: "Projects couldn't complete that action." };
};
