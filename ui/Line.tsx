// A project's or a conversation's row in the hand, from edge to edge: its
// name, and under it how it stands, in the words the desk's rows leave to a
// hover. Its menu opens by a hold, and is in its page's "…" too.
import { Icon, type IconName, Working } from "@matter/ui";
import type { ComponentProps, ReactNode } from "react";
import { type Glance, STANDING_WORDS } from "../src/states.js";
import { Pinned } from "./parts.js";
import { spanOf } from "./standing.js";

const WEEK = 7 * 24 * 60 * 60_000;
const DAY = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" });
/** When, in as little room as a row's end has: how long ago, past a week its day. */
const whenOf = (at: number, now: number) =>
  now - at < WEEK ? (spanOf(now - at)?.short ?? "now") : DAY.format(at);

/** What needs the person, by a sign under its time. */
const SIGNS: Partial<Record<Glance["kind"], IconName>> = {
  failed: "caution",
  approval: "allowed",
  input: "question",
  setup: "question",
  waiting: "waiting",
};

const wordsOf = (glance: Glance): string | undefined =>
  glance.kind === "failed"
    ? glance.words
    : glance.kind === "idle" || glance.kind === "done"
      ? undefined
      : STANDING_WORDS[glance.kind];

export function Line({
  mark,
  title,
  who,
  pinned = false,
  glance,
  at,
  now,
  current,
  ...press
}: Omit<ComponentProps<"button">, "title"> & {
  mark?: ReactNode;
  title: ReactNode;
  /** Who the person talks to there. */
  who?: string;
  pinned?: boolean;
  glance: Glance;
  /** When it last said something; with `now`, its time shows. */
  at?: number | undefined;
  now?: number;
  /** It is what the window shows. */
  current: boolean;
}) {
  const words = wordsOf(glance);
  const since = "since" in glance ? glance.since : at;
  const sign = SIGNS[glance.kind];
  return (
    <button
      {...press}
      type="button"
      className="projects-line"
      data-unseen={glance.kind === "done" || undefined}
      aria-current={current ? "page" : undefined}
    >
      {mark}
      <span className="projects-line-words">
        <span className="projects-line-name">
          {title}
          {pinned && <Pinned />}
        </span>
        {(who || words) && (
          <span className="projects-line-under">
            {who}
            {who && words && " · "}
            {words && <span data-state={toneOf(glance)}>{words}</span>}
          </span>
        )}
      </span>
      <span className="projects-line-end">
        {now !== undefined && since !== undefined && <span>{whenOf(since, now)}</span>}
        {glance.kind === "working" || glance.kind === "connecting" ? (
          <Working label="" />
        ) : glance.kind === "done" ? (
          <span className="projects-row-state-dot" role="img" aria-label="Finished" />
        ) : (
          sign && (
            <span data-state={toneOf(glance)}>
              <Icon name={sign} />
            </span>
          )
        )}
      </span>
    </button>
  );
}

const toneOf = ({ kind }: Glance) =>
  kind === "failed"
    ? "failed"
    : kind === "approval" || kind === "input" || kind === "setup" || kind === "paused"
      ? "asks"
      : undefined;
