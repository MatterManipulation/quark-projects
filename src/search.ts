// Marks the words a search matched inside a line, for the window to show them.

/** Around each match in a line the database finds: two Unicode noncharacters,
 * kept for this. */
export const MATCH_START = "\u{fdd0}";
export const MATCH_END = "\u{fdd1}";

/** A found line as runs of text, each saying whether the search matched it. */
export function matchParts(line: string): { text: string; match: boolean }[] {
  const parts: { text: string; match: boolean }[] = [];
  let match = false;
  for (const piece of line.split(new RegExp(`(${MATCH_START}|${MATCH_END})`, "u"))) {
    if (piece === MATCH_START) match = true;
    else if (piece === MATCH_END) match = false;
    else if (piece) parts.push({ text: piece, match });
  }
  return parts;
}

/** A found line as plain text, for agents. */
export const unmarked = (line: string) =>
  line.replaceAll(MATCH_START, "").replaceAll(MATCH_END, "");
