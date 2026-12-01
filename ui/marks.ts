// Draws each agent's pixel mark from its key, the same everywhere it shows.

/** FNV-1a: a small, stable hash, so a key always draws the same mark. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

const count = (bits: number) => [...bits.toString(2)].filter((bit) => bit === "1").length;

/** An agent's mark as a 5×5 grid, mirrored left to right like Matter's sky
 * draws stars: its left three columns come from the key's bits, and a mark
 * keeps between five and eleven of those fifteen cells, never a blank or a block. */
export function markCells(key: string): boolean[][] {
  let bits = hash(key) & 0x7fff;
  const other = hash(`${key}·`) & 0x7fff;
  if (count(bits) < 5) bits |= other;
  if (count(bits) > 11) bits &= other;
  if (count(bits) < 5 || count(bits) > 11) bits = 0x2a95;
  return Array.from({ length: 5 }, (_, row) => {
    const left = [0, 1, 2].map((column) => ((bits >> (row * 3 + column)) & 1) === 1);
    return [
      left[0] ?? false,
      left[1] ?? false,
      left[2] ?? false,
      left[1] ?? false,
      left[0] ?? false,
    ];
  });
}

const paths = new Map<string, string>();
/** The mark as one SVG path of unit squares in a 5×5 box, made once per key. */
export function markPath(key: string): string {
  let path = paths.get(key);
  if (path === undefined) {
    path = markCells(key)
      .flatMap((row, y) => row.flatMap((filled, x) => (filled ? [`M${x} ${y}h1v1h-1z`] : [])))
      .join("");
    paths.set(key, path);
  }
  return path;
}

/** An agent's colour: one of the theme's six hues, by its key, so it stays the
 * same wherever the agent shows and follows the person's theme. */
export const agentHue = (key: string): string => `var(--matter-hue-${(hash(key) % 6) + 1})`;
