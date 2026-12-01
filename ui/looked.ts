// What the person has looked at, as this window knows it: a chat that
// finished since is one they haven't seen. Memory only, for the window's
// life: a window opened afresh counts every finish before it as seen.
import { createContext, useEffect, useState } from "react";
import type { LiveState } from "../src/service.js";
import { type Looked, lookedNext } from "../src/states.js";

export const LookedContext = createContext<Looked>({});

/** `looked`, kept up with what the agents say and which conversation is on screen. */
export function useLooked(agents: LiveState["agents"], shown: string | undefined): Looked {
  const [looked, setLooked] = useState<Looked>({});
  useEffect(() => {
    setLooked((before) => lookedNext(before, agents, shown, Date.now()));
  }, [agents, shown]);
  return looked;
}
