// What the person has looked at, as this window knows it: a chat that
// finished since is one they haven't seen. One record per computer, which the
// list and a project's own page both read. Memory only, for the window's
// life: a window opened afresh counts every finish before it as seen.
import { useComputer } from "@matter/sdk/window";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { LiveState } from "../src/service.js";
import { type Looked, lookedNext } from "../src/states.js";

type Agents = LiveState["agents"];
const NOTHING: Looked = {};

const LooksContext = createContext<{
  /** By the computer's `on`. */
  looks: Readonly<Record<string, Looked>>;
  look(on: string, agents: Agents, shown: string | undefined): void;
}>({ looks: {}, look: () => {} });

/** Holds what was looked at for the pages in it. */
export function Looks({ children }: { children: ReactNode }) {
  const [looks, setLooks] = useState<Readonly<Record<string, Looked>>>({});
  const look = useCallback((on: string, agents: Agents, shown: string | undefined) => {
    setLooks((before) => {
      const was = before[on] ?? NOTHING;
      const next = lookedNext(was, agents, shown, Date.now());
      return next === was ? before : { ...before, [on]: next };
    });
  }, []);
  const value = useMemo(() => ({ looks, look }), [looks, look]);
  return <LooksContext value={value}>{children}</LooksContext>;
}

/** What the person has looked at on this part's computer, kept up with what
 * its agents say and, from the page that draws one, the conversation in sight. */
export function useLooked(agents: Agents, inSight?: string): Looked {
  const on = useComputer()?.on ?? "";
  const { looks, look } = useContext(LooksContext);
  useEffect(() => look(on, agents, inSight), [look, on, agents, inSight]);
  return looks[on] ?? NOTHING;
}

/** The record the rows drawn in it read. */
export const LookedContext = createContext<Looked>(NOTHING);
