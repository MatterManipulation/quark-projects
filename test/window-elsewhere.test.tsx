// @vitest-environment jsdom
// The window where the person isn't at its computer (another computer's
// Matter, a phone): what would act on that computer's own screen, or hand it
// a file of this device, isn't offered; and a chooser that can't open says why.

import type { QuarkClient } from "@matter/sdk/window";
import { act } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { all, button, click, draw, one, panel, requested } from "./window-harness.js";

/** The folder's path as the clipboard was given it. */
const copied: string[] = [];
Object.defineProperty(navigator, "clipboard", {
  configurable: true,
  value: { writeText: async (text: string) => void copied.push(text) },
});
afterEach(() => {
  copied.length = 0;
});

test("a project's folder is shown where it lives only at its computer; elsewhere its press copies the path", async () => {
  const showInFolder = vi.fn(async () => {});
  const client = { showInFolder } as unknown as QuarkClient;
  await draw({ project: "p1" }, { client });
  const folder = () => one("region", "Folder", panel());
  await click(button("Show the folder", folder()));
  expect(showInFolder).toHaveBeenCalledTimes(1);
  await draw({ project: "p1" }, { client, here: false });
  expect(all("button", "Show the folder", folder())).toEqual([]);
  await click(button("Copy folder path", folder()));
  expect(copied).toEqual(["/work/apartment"]);
  await click(button("Folder options", folder()));
  expect(all("menuitem", "Show folder")).toEqual([]);
  expect(showInFolder).toHaveBeenCalledTimes(1);
});

test("a file dropped away from the project's computer is never added; the panel says why", async () => {
  const client = { pathOf: (file: File) => `/Users/sam/${file.name}` } as unknown as QuarkClient;
  await draw({ project: "p2" }, { client, here: false });
  const drop = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(drop, "dataTransfer", {
    value: { types: ["Files"], files: [new File(["a"], "lease.pdf")] },
  });
  const files = () => one("region", "Files and links", panel());
  await act(async () => files().dispatchEvent(drop));
  expect(requested).toEqual([]);
  expect(files().textContent).toContain(
    "A file from this device can't be given to a project on another computer.",
  );
});

test("away from the project's computer the panel invites no drop: it points to Add file, before a drag, during one and after", async () => {
  await draw({ project: "p2" }, { here: false });
  const files = () => one("region", "Files and links", panel());
  const hint = () => files().querySelector(".projects-hint-line")?.textContent;
  expect(hint()).toBe("Add a file or paste a link");
  const over = new Event("dragover", { bubbles: true, cancelable: true });
  Object.defineProperty(over, "dataTransfer", { value: { types: ["Files"], files: [] } });
  await act(async () => files().dispatchEvent(over));
  expect(files().hasAttribute("data-dragging")).toBe(false);
  expect(hint()).toBe("A file from this device can't be added here: use Add file.");
  const drop = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(drop, "dataTransfer", {
    value: { types: ["Files"], files: [new File(["a"], "lease.pdf")] },
  });
  await act(async () => files().dispatchEvent(drop));
  expect(files().textContent).toContain("Add file chooses one of that computer's own files.");
});

const unavailable = {
  code: "CHOOSER_UNAVAILABLE",
  message: "The file chooser couldn't open.",
  guidance: "Try again.",
};

test("a folder chooser that can't open says why in the New project form", async () => {
  const client = { pickDirectory: () => Promise.reject(unavailable) } as unknown as QuarkClient;
  await draw({}, { client });
  await click(button("New project"));
  await click(button("Choose the folder its agents work in"));
  expect(one("dialog", "New project").textContent).toContain("The file chooser couldn't open.");
});

test("a file chooser that can't open says why under Files and links", async () => {
  const client = { pickFile: () => Promise.reject(unavailable) } as unknown as QuarkClient;
  await draw({ project: "p1" }, { client });
  const files = () => one("region", "Files and links", panel());
  await click(button("Add file", files()));
  expect(files().textContent).toContain("The file chooser couldn't open.");
});
