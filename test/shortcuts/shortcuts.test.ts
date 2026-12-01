import { expect, test } from "vitest";
import { commands } from "../../src/service.js";

test("New project can run while typing when given keys in Settings", () => {
  expect(commands.newProject.spec.inFields).toBe(true);
});
