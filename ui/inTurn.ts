// A method's asks one after another, for what the person can ask again while
// one goes: a handle runs one at a time and starts nothing while a run goes,
// so a second pin, file or gluon change would be dropped. Each waits its turn
// instead. What still waits when the component goes doesn't run, as the run
// that is going is interrupted then (`useCall`).
import type { CallHandle, Ran } from "@matter/sdk/window";
import { useCallback, useEffect, useRef, useState } from "react";

export interface InTurn<I, O, E> {
  readonly run: CallHandle<I, O, E>["run"];
  /** Why the first ask that failed did, of those made since all before them
   * were done: a later one that goes well doesn't take it away, as the
   * handle's own `problem` would. */
  readonly problem: CallHandle<I, O, E>["problem"];
}

export function useInTurn<I, O, E>({ run }: CallHandle<I, O, E>): InTurn<I, O, E> {
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const waiting = useRef(0);
  const left = useRef(false);
  const [problem, setProblem] = useState<CallHandle<I, O, E>["problem"]>();
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  const ask = useCallback(
    (...input: Parameters<typeof run>) => {
      if (waiting.current === 0) setProblem(undefined);
      waiting.current += 1;
      const next = last.current
        .then(
          (): Promise<Ran<O, E>> =>
            left.current ? Promise.resolve({ ok: false, reason: "interrupted" }) : run(...input),
        )
        .then((ran) => {
          waiting.current -= 1;
          if (!ran.ok && ran.problem) {
            const { problem: why } = ran;
            setProblem((first) => first ?? why);
          }
          return ran;
        });
      last.current = next;
      return next;
    },
    [run],
  );
  return { run: ask, problem };
}
