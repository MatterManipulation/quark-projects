// How something in the sidebar stands, as its row shows it at a glance, in
// Matter's words for how an agent stands (`STANDING_WORDS`).
import { Icon, Tooltip, Working } from "@matter/ui";
import type { ReactNode } from "react";
import { type Glance, STANDING_WORDS, type Standing } from "../src/states.js";

/** The dot that says, folded, that something inside needs the person: the
 * line it sits on says what it holds, and this says the rest, in Matter's
 * word for it, to whoever can't see the dot. */
export function StandingDot({ standing }: { standing: Exclude<Standing, "idle"> }) {
  return (
    <span
      className="projects-state"
      data-state={standing === "failed" ? "failed" : "asks"}
      role="img"
      aria-label={STANDING_WORDS[standing]}
    />
  );
}

const MINUTE = 60_000;

/** How long, as a row says it in a glance ("4m", "2h", "3d") and in words
 * for whoever can't see it; nothing under a minute. */
export function spanOf(ms: number): { short: string; words: string } | undefined {
  const minutes = Math.floor(ms / MINUTE);
  if (minutes < 1) return undefined;
  if (minutes < 60) return { short: `${minutes}m`, words: `${minutes} min` };
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return { short: `${hours}h`, words: `${hours} h` };
  const days = Math.floor(hours / 24);
  return { short: `${days}d`, words: `${days === 1 ? "1 day" : `${days} days`}` };
}

/** A span shown short, said in words. */
function Span({ since, now, said }: { since: number | undefined; now: number; said: string }) {
  const span = since === undefined ? undefined : spanOf(now - since);
  if (!span) return null;
  return (
    <>
      <span className="projects-row-state-time" aria-hidden="true">
        {span.short}
      </span>
      <span className="projects-unseen">{` ${said} ${span.words}`}</span>
    </>
  );
}

/** A state's sign, a dot that says itself in Matter's Tooltip; a screen
 * reader hears `said`, or nothing where the row's own words say it. */
function Sign({
  state,
  words,
  said,
}: {
  state: "failed" | "asks";
  /** What its Tooltip says. */
  words: string;
  said?: string;
}) {
  return (
    <Tooltip label={words}>
      <span
        className="projects-row-sign"
        data-state={state}
        {...(said ? { role: "img", "aria-label": said } : { "aria-hidden": true })}
      />
    </Tooltip>
  );
}

/** What a row shows at its end, never taking the name's room: that it failed,
 * its why and next step in its sign's Tooltip; that it waits on the person,
 * in Matter's words, and since when, which a narrow rail says with its sign
 * alone; that it works, connects or waits on its own work, and for how long,
 * waiting with a still sign; that a plan is ready; that it finished while the
 * person looked elsewhere and when; at rest, `quiet`, which waits for the row
 * in hand. As the rail narrows the time goes first (sidebar.css). */
export function RowGlance({
  glance,
  now,
  quiet,
}: {
  glance: Glance;
  now: number;
  quiet: ReactNode;
}) {
  switch (glance.kind) {
    case "idle":
      return quiet;
    case "failed":
      return (
        <span className="projects-row-state" data-state="failed">
          <Sign state="failed" words={glance.words} said={glance.words} />
        </span>
      );
    case "approval":
    case "input":
    case "setup":
    case "paused": {
      const span = glance.since === undefined ? undefined : spanOf(now - glance.since);
      const words = STANDING_WORDS[glance.kind];
      return (
        <span className="projects-row-state" data-state="asks">
          <span className="projects-row-state-words">{words}</span>
          <Sign state="asks" words={span ? `${words} · ${span.short}` : words} />
          <Span since={glance.since} now={now} said="for" />
        </span>
      );
    }
    case "working":
    case "connecting":
      return (
        <span className="projects-row-state" data-state="working">
          <Working label={STANDING_WORDS[glance.kind]} />
          <Span since={glance.since} now={now} said="for" />
        </span>
      );
    case "waiting":
      return (
        <span className="projects-row-state" data-state="waiting">
          <Icon name="waiting" className="projects-row-waiting" />
          <span className="projects-row-state-words">{STANDING_WORDS.waiting}</span>
          <Span since={glance.since} now={now} said="for" />
        </span>
      );
    case "plan":
      return (
        <span className="projects-row-state" data-state="plan">
          <span className="projects-row-state-words">{STANDING_WORDS.plan}</span>
        </span>
      );
    case "done": {
      const span = spanOf(now - glance.since);
      return (
        <span className="projects-row-state" data-state="done">
          <span className="projects-row-state-dot" aria-hidden="true" />
          <span className="projects-row-state-time" aria-hidden="true">
            {span?.short ?? "now"}
          </span>
          <span className="projects-unseen">
            {span ? ` Finished ${span.words} ago` : " Just finished"}
          </span>
        </span>
      );
    }
  }
}
