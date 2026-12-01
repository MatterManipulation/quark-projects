import { expect, it } from "vitest";
import { MATCH_END as E, matchParts, MATCH_START as S, unmarked } from "../src/search.js";

it("splits a found line into the runs a search matched and those it didn't", () => {
  expect(matchParts(`…both ${S}installers${E} and their ${S}check${E}sums.`)).toEqual([
    { text: "…both ", match: false },
    { text: "installers", match: true },
    { text: " and their ", match: false },
    { text: "check", match: true },
    { text: "sums.", match: false },
  ]);
  expect(matchParts(`cut ${S}mid`)).toEqual([
    { text: "cut ", match: false },
    { text: "mid", match: true },
  ]);
  expect(unmarked(`both ${S}installers${E}`)).toBe("both installers");
});
