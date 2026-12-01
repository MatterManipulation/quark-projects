import type { CSSProperties } from "react";
import { agentHue, markPath } from "./marks.js";

/** An agent's pixel mark on a tint of its colour, decoration beside its name;
 * how its project stands is its row's to say. `size` in pixels, where its
 * place sets one. */
export function AgentMark({ agentKey, size }: { agentKey: string; size?: number }) {
  return (
    <span
      className="projects-agent-mark"
      style={
        {
          "--projects-agent": agentHue(agentKey),
          ...(size ? { "--projects-mark": `${size}px` } : {}),
        } as CSSProperties
      }
      aria-hidden="true"
    >
      <svg viewBox="0 0 5 5" aria-hidden="true">
        <path d={markPath(agentKey)} />
      </svg>
    </span>
  );
}

export const agentOf = (key: string, main: { key: string }, name: string) => ({
  key,
  name,
  color: agentHue(main.key),
  mark: <AgentMark agentKey={main.key} size={16} />,
});
