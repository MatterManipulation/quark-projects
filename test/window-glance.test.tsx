// @vitest-environment jsdom
// A project held as a gluon, wherever another quark or a conversation holds it.

import { expect, test } from "vitest";
import { atRest, draw, Glance, handed, live, one } from "./window-harness.js";

test("a held project's framed preview is its main agent's latest answer as Markdown, under Matter's head that names it", async () => {
  await draw({}, { shown: <Glance id="p1" open={() => {}} /> });
  expect(one("figure").textContent).toContain("The deposit is two months of rent.");
  expect(document.querySelector("strong")?.textContent).toBe("two months");
  // Matter's head names it: the preview names nothing.
  expect(document.querySelector("figcaption")).toBeNull();
});

test("framed, a project with no answer to show adds nothing under Matter's head", async () => {
  await draw({}, { shown: <Glance id="p2" open={() => {}} /> });
  expect(document.body.textContent).toBe("");
});

test("in a quark's own box, a project names its agent, and says its answer shows once its conversation is open", async () => {
  await draw({}, { shown: <Glance id="p1" open={() => {}} framed={false} /> });
  expect(document.querySelector("figcaption")?.textContent).not.toBe("");
  // p2's main agent hasn't been opened this run: nothing says whether it answered.
  await draw({}, { shown: <Glance id="p2" open={() => {}} framed={false} /> });
  expect(document.body.textContent).not.toContain("hasn't answered yet");
  expect(document.body.textContent).toContain("latest answer shows once you open the project");
  // Open, with no answer: it hasn't answered.
  await draw(
    {},
    {
      shown: <Glance id="p2" open={() => {}} framed={false} />,
      value: { ...live, agents: { ...live.agents, mp2: { status: atRest } } },
    },
  );
  expect(document.body.textContent).toContain("hasn't answered yet");
});

test("beside a conversation, a held project is its main conversation, with its message box", async () => {
  await draw({}, { shown: <Glance id="p1" open={() => {}} place="pane" /> });
  expect(document.querySelector("figure")).toBeNull();
  expect(handed("mp1").agent).toMatchObject({ key: "mp1" });
});
