// Projects' inbox for other quarks (`@matter/projects`, public/projects.ts),
// as far as a test can reach it today: startQuark serves no contract version
// ("doesn't implement inbox@1"), and runQuark builds a quark that uses this
// contract before it can see Projects (PROVIDER_MISSING), so its list, its
// refusal of a caller that isn't a quark, the ten messages a minute and who
// they say wrote wait on the kit.
import { expect, it } from "@effect/vitest";
import * as Schema from "effect/Schema";
import {
  MessageInvalid,
  ProjectInboxRateLimit,
  ProjectNotFound,
  QuarkCallerRequired,
} from "../public/errors.js";
import { projectInbox } from "../public/projects.js";
import { ChatDeleting, ChatNotFound } from "../src/errors.js";

it("publishes only the inbox's own failures, so another quark's types say what it can meet", () => {
  const { tell, projects } = projectInbox.v1;
  for (const own of [
    new ProjectNotFound({ id: "p1" }),
    new MessageInvalid({ room: 0 }),
    new ProjectInboxRateLimit({ retryAt: 60_000 }),
    new QuarkCallerRequired(),
  ])
    expect(Schema.is(tell.errors)(own)).toBe(true);
  for (const other of [new ChatNotFound({ id: "h1" }), new ChatDeleting()])
    expect(Schema.is(tell.errors)(other)).toBe(false);
  expect(Schema.is(projects.errors)(new ProjectNotFound({ id: "p1" }))).toBe(false);
});

it("takes from another quark at most 200,000 characters at a time, and says its rate in its own code", () => {
  const input = Schema.decodeUnknownResult(projectInbox.v1.tell.input as Schema.Codec<unknown>);
  expect(input({ project: "p1", text: "x".repeat(200_000) })._tag).toBe("Success");
  expect(input({ project: "p1", text: "x".repeat(200_001) })._tag).toBe("Failure");
  const limited = new ProjectInboxRateLimit({ retryAt: 60_000 });
  expect([limited._tag, limited.retryAt]).toEqual(["PROJECT_INBOX_RATE_LIMIT", 60_000]);
});
