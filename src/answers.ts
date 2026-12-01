// How much of a project one tool answer holds, as Matter takes an agent's
// answer: a project read on by `next` when it doesn't fit one.
import { CONTEXT_LIMITS, type GluonRef } from "@matter/sdk";
import type { Item } from "./model.js";

/** The most an answer's JSON may be: as much as Matter lets an agent's tool
 * answer hold, less room for the frame Matter counts with it. */
export const ANSWER_BYTES = CONTEXT_LIMITS.textBytes - 1_024;
const encoder = new TextEncoder();
/** How many bytes `value` is as the JSON an agent reads. */
export const bytesOf = (value: unknown) => encoder.encode(JSON.stringify(value)).length;

/** A project as an agent reads it, whole. */
export interface ProjectRead {
  name: string;
  mainName: string;
  folder: string;
  section: string | null;
  instructions: string;
  items: readonly Item[];
  gluons: readonly GluonRef[];
}
/** A page of a project: the first with its names, folder and section, the
 * rest with only what goes on. */
export type ProjectPage = Partial<Pick<ProjectRead, "name" | "mainName" | "folder" | "section">> &
  Pick<ProjectRead, "instructions" | "items" | "gluons"> & { next?: number };

/**
 * The page of `whole` from `from`, a place in what may run long, in order:
 * the instructions by character (as a person counts them), then the files
 * and links, then the gluons, each whole. The first page holds the project's
 * names, folder and section; each holds as much from `from` as fits
 * `ANSWER_BYTES`, with `next` while more is left. Joined as they come, the pages' instructions
 * are the instructions. Any one file, link or gluon fits beside the rest of a
 * page, whatever its fields hold, so every page moves on.
 */
export function projectPage(whole: ProjectRead, from = 0): ProjectPage {
  const characters = Array.from(whole.instructions);
  const { name, mainName, folder, section } = whole;
  const head = from === 0 ? { name, mainName, folder, section } : {};
  let page: ProjectPage = { ...head, instructions: "", items: [], gluons: [] };
  // With room kept for the largest `next`.
  const fits = (candidate: ProjectPage) =>
    bytesOf({ ...candidate, next: Number.MAX_SAFE_INTEGER }) <= ANSWER_BYTES;
  let at = from;
  if (at < characters.length) {
    // The most characters from `at` that fit, found by halving.
    let low = at;
    let high = characters.length;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (fits({ ...page, instructions: characters.slice(at, middle).join("") })) low = middle;
      else high = middle - 1;
    }
    page = { ...page, instructions: characters.slice(at, low).join("") };
    at = low;
    if (at < characters.length) return { ...page, next: at };
  }
  const lists = [
    ["items", whole.items, characters.length],
    ["gluons", whole.gluons, characters.length + whole.items.length],
  ] as const;
  for (const [field, list, start] of lists)
    for (let index = Math.max(at - start, 0); index < list.length; index++) {
      const more = { ...page, [field]: [...page[field], list[index]] };
      if (!fits(more)) return { ...page, next: start + index };
      page = more;
    }
  return page;
}
