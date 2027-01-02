import type { CodedFailure } from "@matter/sdk";
import type { CallHandle, Read } from "@matter/sdk/window";
import { useCall } from "@matter/sdk/window";
import { Button, ProblemNotice, RenameField, Tooltip, type useRename } from "@matter/ui";
import { type ComponentProps, type ReactNode, useEffect, useRef, useState } from "react";
import { AUTOMATIC_TURNS, type Conversation, type GoesRow } from "../src/model.js";
import { type AgentLive, type LiveState, projectsService } from "../src/service.js";
import { PencilIcon, PinIcon } from "./icons.js";

/** A failure as the window says it: its words, and what to do. */
export type ProblemWords = NonNullable<ComponentProps<typeof ProblemNotice>["problem"]>;

/** Copies a folder's path. A page without a secure context, as a phone's may
 * be, has no clipboard: it says so as Matter's own copy of a path does. */
export const copyPath = async (path: string) => {
  if (!navigator.clipboard) throw new Error("Matter couldn't copy the path.");
  await navigator.clipboard.writeText(path);
};

/** What deleting does, in the window's dialog: each row a line, as its label and value read on. */
export const GoesLines = ({ rows }: { rows: readonly GoesRow[] }) =>
  rows.map(({ label, value }) => (
    <p key={label}>
      {label} {value}.
    </p>
  ));

/** Something the person acts on, over the conversation's input: a quiet card in its tone's ink. */
export function Notice({
  tone,
  role,
  children,
  action,
}: {
  tone: "info" | "danger";
  role: "status" | "alert";
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="projects-notice" data-tone={tone} role={role}>
      <div className="projects-notice-text">{children}</div>
      {action}
    </div>
  );
}

/** What Projects couldn't do with an agent, or Matter couldn't open again,
 * over its conversation's input, with the way on: Try again. Once it works,
 * the page's own open is read again (`reopened`), so its failure, cured too,
 * doesn't show (`Unopened`). */
export function Trouble<Input>({
  agent,
  retry,
  input,
  reopened,
}: {
  agent: AgentLive | undefined;
  retry: CallHandle<Input, unknown, CodedFailure>;
  input: Input;
  reopened: () => void;
}) {
  const tryAgain = (
    <Button
      size="sm"
      disabled={retry.busy}
      onClick={() =>
        void retry
          .run(...([input] as Input extends void ? [] : [Input]))
          .then((ran) => ran.ok && reopened())
      }
    >
      Try again
    </Button>
  );
  return (
    <>
      {agent?.problem ? (
        <Notice tone="danger" role="alert" action={tryAgain}>
          <ProblemNotice problem={agent.problem} />
        </Notice>
      ) : (
        // Matter says why it couldn't open it again; the way on is Projects'.
        agent?.status?.failure && <div className="projects-retry">{tryAgain}</div>
      )}
      {/* Why Try again failed, while there is still something to try again. */}
      {(agent?.problem || agent?.status?.failure) && retry.problem && (
        <ProblemNotice problem={retry.problem} />
      )}
    </>
  );
}

/** Why Projects couldn't get a conversation's agent for Matter to draw, with
 * Try again, unless the agent says the same of itself: what Matter refused
 * Projects shows on the agent (`Trouble`), and what stopped the open before
 * Matter was asked only this read knows. */
export function Unopened<O, E extends { readonly message: string; readonly code?: string }>({
  opened,
  agent,
}: {
  opened: Read<O, E> & { readonly again: () => void };
  agent: AgentLive | undefined;
}) {
  if (opened.kind !== "failed" || opened.problem.code === agent?.problem?.code) return null;
  return (
    <Notice
      tone="danger"
      role="alert"
      action={
        <Button size="sm" onClick={opened.again}>
          Try again
        </Button>
      }
    >
      <ProblemNotice problem={opened.problem} />
    </Notice>
  );
}

/** What a conversation the person writes in shows over its input: Continue
 * once automatic messages ran out, and its agent's trouble. */
export function ConversationNotices({
  conversation,
  live,
  reopened,
}: {
  conversation: Pick<Conversation, "id" | "key" | "paused">;
  live: LiveState;
  reopened: () => void;
}) {
  const resume = useCall(projectsService.continue);
  const retry = useCall(projectsService.retry);
  return (
    <>
      {conversation.paused && (
        <Notice
          tone="info"
          role="status"
          action={
            <Button
              size="sm"
              variant="primary"
              disabled={resume.busy}
              onClick={() => void resume.run({ conversation: conversation.id })}
            >
              Continue
            </Button>
          }
        >
          Paused after {AUTOMATIC_TURNS} messages from agents since you last wrote.
        </Notice>
      )}
      {conversation.paused && resume.problem && <ProblemNotice problem={resume.problem} />}
      <Trouble
        agent={live.agents[conversation.key]}
        retry={retry}
        input={{ conversation: conversation.id }}
        reopened={reopened}
      />
    </>
  );
}

/** A row's name, by hand or by the agent (`useRename`). */
export type Renaming = ReturnType<typeof useRename>;

/** A row's name, quieter while the agent names it. */
export const Named = ({ renaming, children }: { renaming: Renaming; children: ReactNode }) => (
  <span
    className={renaming.naming ? "projects-row-title matter-naming" : "projects-row-title"}
    title={typeof children === "string" ? children : undefined}
    aria-busy={renaming.naming || undefined}
  >
    {children}
  </span>
);

/** Said of a pinned row, quietly, beside its title. */
export const Pinned = () => (
  <span className="projects-row-pin" role="img" aria-label="Pinned">
    <PinIcon />
  </span>
);

/** A name that renames where it shows: pressed, it is the kit's field; Enter
 * or leaving the field keeps the new one, Escape the old, and either by the
 * keyboard returns focus to the name; a refusal says why. */
export function Title({
  label,
  name,
  field,
  rename,
  problem,
}: {
  label: string;
  name: string;
  /** What its field is called. */
  field: string;
  rename(name: string): Promise<unknown>;
  problem: ProblemWords | undefined;
}) {
  const [editing, setEditing] = useState(false);
  // The new name, shown while it's on its way: the latest asked for, which an
  // earlier one settling doesn't put away, the same words or not.
  const [sending, setSending] = useState<{ name: string }>();
  const shown = sending?.name ?? name;
  const button = useRef<HTMLButtonElement>(null);
  /** The keyboard ended the edit, so it goes back to the name. */
  const byKey = useRef(false);
  useEffect(() => {
    if (!editing && byKey.current) {
      byKey.current = false;
      button.current?.focus();
    }
  }, [editing]);
  const keep = (kept: string | null, keyed: boolean) => {
    byKey.current = keyed;
    setEditing(false);
    if (kept === null) return;
    const asked = { name: kept };
    setSending(asked);
    void rename(kept).finally(() => setSending((now) => (now === asked ? undefined : now)));
  };
  return (
    <>
      {editing ? (
        <RenameField name={shown} label={field} className="projects-title-input" onDone={keep} />
      ) : (
        <Tooltip label={label}>
          <button
            ref={button}
            type="button"
            className="projects-title"
            onClick={() => setEditing(true)}
          >
            <span className="projects-title-text">{shown}</span>
            <PencilIcon />
          </button>
        </Tooltip>
      )}
      {problem && <ProblemNotice problem={problem} />}
    </>
  );
}
