import { expect, it } from "vitest";
import { agentHue, markCells, markPath } from "../ui/marks.js";

it("gives each key one of the theme's colours and its own mark", () => {
  expect(agentHue("tt1")).toMatch(/^var\(--matter-hue-[1-6]\)$/);
  expect(new Set(["mp1", "chath1", "tt1", "tt2", "tt3"].map(markPath)).size).toBe(5);
});

it("draws a mark mirrored left to right, never blank and never a block", () => {
  for (const key of ["mp1", "chath1", "tt1", "a", "zzzzzzzz", ""]) {
    const cells = markCells(key);
    for (const row of cells) expect(row).toEqual([...row].reverse());
    const kept = cells.flatMap((row) => row.slice(0, 3)).filter(Boolean).length;
    expect(kept).toBeGreaterThanOrEqual(5);
    expect(kept).toBeLessThanOrEqual(11);
  }
});
