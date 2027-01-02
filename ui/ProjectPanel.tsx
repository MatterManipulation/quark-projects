// The project's panel: its folder, the person's instructions, and the files
// and links and gluons its agents are shown. Each section is a heading, what it
// holds, and its way to add, drawn as Matter's GluonList draws its own.
import type { GluonRef } from "@matter/sdk";
import { problemOf } from "@matter/sdk";
import type { QuarkClient } from "@matter/sdk/window";
import { useCall, useHere } from "@matter/sdk/window";
import {
  ActionMenu,
  Button,
  GluonList,
  ModalBackdrop,
  ModalPanel,
  ProblemNotice,
  TextAreaField,
  Tooltip,
  useActionMenu,
  useInHand,
} from "@matter/ui";
import * as Schema from "effect/Schema";
import {
  type ReactNode,
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import ReactMarkdown from "react-markdown";
import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import { INSTRUCTIONS_CHARS, instructionsSchema, type Project } from "../src/model.js";
import { projectsService } from "../src/service.js";
import { FolderIcon, MoreIcon, PencilIcon, PlusIcon } from "./icons.js";
import { useInTurn } from "./inTurn.js";
import { ProjectHome } from "./ProjectHome.js";
import { ProjectItems } from "./ProjectItems.js";
import type { Shown } from "./ProjectsWindow.js";
import { copyPath, type ProblemWords } from "./parts.js";
import type { views } from "./views.js";

export function ProjectPanel({
  project,
  client,
  shown,
}: {
  project: Project;
  client: QuarkClient;
  /** What the window shows, among the project's chats in the hand. */
  shown: Shown;
}) {
  const hand = useInHand();
  // Held over both, so what is being written stays as the page widens or narrows.
  const [writing, setWriting] = useState(false);
  const write = () => setWriting(true);
  return (
    <>
      {hand ? (
        <ProjectHome project={project} client={client} shown={shown} write={write} />
      ) : (
        <aside className="projects-panel" aria-label="Project">
          <Folder project={project} client={client} />
          <Instructions project={project} client={client} write={write} />
          <ProjectItems project={project} client={client} />
          <Gluons project={project} />
        </aside>
      )}
      {writing && <InstructionsDialog project={project} close={() => setWriting(false)} />}
    </>
  );
}

/** The person's rules for the project: read as they wrote them, written in a
 * dialog with room. */
function Instructions({
  project,
  client,
  write,
}: {
  project: Project;
  client: QuarkClient;
  write(): void;
}) {
  const heading = useId();
  const verb = project.instructions ? "Edit" : "Write";
  return (
    <section className="projects-block" aria-labelledby={heading}>
      <h3 id={heading}>Instructions</h3>
      {project.instructions ? (
        // New words start at their first lines, measured again.
        <Clamped key={project.instructions} text={project.instructions} client={client} />
      ) : (
        <p className="projects-quiet projects-hint-line">Rules every agent in this project reads</p>
      )}
      <button
        type="button"
        className="projects-add"
        aria-label={`${verb} instructions`}
        onClick={write}
      >
        {project.instructions ? <PencilIcon /> : <PlusIcon />}
        {verb}
      </button>
    </section>
  );
}

/** The folder its agents work in: its end shows, it opens where the system
 * shows files, and its menu copies its path; when either can't, it says why.
 * Showing it opens a window on its computer's own screen, so only the person
 * at that computer is offered it; elsewhere its press copies the path. */
function Folder({ project, client }: { project: Project; client: QuarkClient }) {
  const heading = useId();
  const here = useHere();
  const [problem, setProblem] = useState<ProblemWords>();
  const said = (work: Promise<void>) =>
    void work.then(
      () => setProblem(undefined),
      (error: unknown) => setProblem(problemOf(error)),
    );
  const show = () => said(client.showInFolder(project.folder));
  const copy = () => said(copyPath(project.folder));
  const menu = useActionMenu();
  return (
    <section className="projects-block" aria-labelledby={heading}>
      <h3 id={heading}>Folder</h3>
      <div {...menu.target} className="projects-item">
        {/* The path is cut where the panel ends: its Tooltip says it whole. */}
        <Tooltip label={project.folder}>
          <button
            type="button"
            className="projects-item-open"
            aria-label={here ? "Show the folder" : "Copy folder path"}
            onClick={here ? show : copy}
          >
            <FolderIcon />
            <span className="projects-folder-path">
              <bdi>{project.folder}</bdi>
            </span>
          </button>
        </Tooltip>
        <span className="projects-row-actions">
          <Tooltip label="Folder options">
            <Button
              {...menu.button}
              size="sm"
              icon={<MoreIcon />}
              aria-label="Folder options"
              active={menu.open}
            />
          </Tooltip>
          <ActionMenu
            menu={menu}
            label="Folder"
            groups={[
              [
                ...(here ? [{ label: "Show folder", onSelect: show }] : []),
                { label: "Copy folder path", onSelect: copy },
              ],
            ]}
          />
        </span>
      </div>
      {problem && <ProblemNotice problem={problem} />}
    </section>
  );
}

/** A heading in what the person wrote, as a strong line of it. */
const asLine = ({ children }: { children?: ReactNode }) => (
  <p className="projects-written-heading">{children}</p>
);
const HEADINGS_AS_LINES = {
  h1: asLine,
  h2: asLine,
  h3: asLine,
  h4: asLine,
  h5: asLine,
  h6: asLine,
};

/** What the person wrote, its Markdown as formatting (`words`). Its links open
 * in the person's browser, saying why when one can't (`unopened`), and its
 * headings read as strong lines, not sections of the panel. `reached` hears
 * the keyboard come to a link. */
function useWritten(text: string, client: QuarkClient, reached?: () => void) {
  const [unopened, setUnopened] = useState<ProblemWords>();
  // One component while the client lasts: a new one would remake each link at every update.
  const components = useMemo(
    () => ({
      a: ({ href, children }: { href?: string; children?: ReactNode }) => (
        <a
          href={href}
          onFocus={(event) => {
            if (event.target.matches(":focus-visible")) reached?.();
          }}
          onClick={(event) => {
            event.preventDefault();
            // Markdown clears an address it won't link: no address for Matter to refuse.
            if (!href) {
              setUnopened({ message: "Only web links open from here." });
              return;
            }
            void client.openExternal(href).then(
              () => setUnopened(undefined),
              (error: unknown) => setUnopened(problemOf(error)),
            );
          }}
        >
          {children}
        </a>
      ),
      ...HEADINGS_AS_LINES,
    }),
    [client, reached],
  );
  const words = (
    <ReactMarkdown remarkPlugins={[remarkGfm, remarkBreaks]} components={components}>
      {text}
    </ReactMarkdown>
  );
  return { words, unopened };
}

/** What the person wrote in the panel: its first lines, and all of it once
 * they ask or the keyboard reaches a link those may clip. */
function Clamped({ text, client }: { text: string; client: QuarkClient }) {
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const { words, unopened } = useWritten(
    text,
    client,
    useCallback(() => setOpen(true), []),
  );
  // Whether it runs past its first lines at the panel's width now.
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || open) return;
    const measure = () => setLong(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open]);
  return (
    <>
      <div
        ref={box}
        className="projects-written"
        data-open={open || undefined}
        data-long={(long && !open) || undefined}
      >
        {words}
      </div>
      {long && (
        <button
          type="button"
          className="projects-link projects-written-more"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Show less" : "Show all"}
        </button>
      )}
      {unopened && <ProblemNotice problem={unopened} />}
    </>
  );
}

/** The instructions in the hand: read whole, Edit writing them in the
 * dialog's place. */
export function InstructionsSheet({
  project,
  client,
  close,
  write,
}: {
  project: Project;
  client: QuarkClient;
  close(): void;
  write(): void;
}) {
  const heading = useId();
  const { words, unopened } = useWritten(project.instructions, client);
  return (
    <ModalBackdrop onClose={close} label="Close Instructions">
      <ModalPanel width="medium" aria-labelledby={heading} className="projects-dialog">
        <h2 id={heading}>Instructions</h2>
        <div className="projects-dialog-body">
          <div className="projects-written" data-open="">
            {words}
          </div>
          {unopened && <ProblemNotice problem={unopened} />}
        </div>
        <div className="projects-dialog-actions">
          <Button variant="ghost" onClick={close}>
            Close
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              close();
              write();
            }}
          >
            Edit
          </Button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}

/** The instructions written with room: saved when the person says, which each
 * agent takes before its next turn. */
function InstructionsDialog({ project, close }: { project: Project; close(): void }) {
  const heading = useId();
  // Until the person writes, as they stand now: what an agent or another
  // window changed meanwhile isn't theirs to undo.
  const [typed, setTyped] = useState<string>();
  const text = typed ?? project.instructions;
  const save = useCall(projectsService.setInstructions);
  const changed = text.trim() !== project.instructions;
  const refused = Schema.is(instructionsSchema)(text.trim())
    ? undefined
    : "Use at most 8000 characters, with line breaks between paragraphs.";
  return (
    // What the person wrote holds the dialog open: Cancel puts it away.
    <ModalBackdrop onClose={close} label="Close Instructions" dismissible={!changed && !save.busy}>
      <ModalPanel
        as="form"
        width="medium"
        aria-labelledby={heading}
        className="projects-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (!changed || refused !== undefined || save.busy) return;
          void save.run({ project: project.id, instructions: text.trim() }).then((done) => {
            if (done.ok) close();
          });
        }}
      >
        <h2 id={heading}>Instructions</h2>
        {/* What is being saved can't be written over meanwhile: its answer closes the form. */}
        <div className="projects-dialog-body">
          <fieldset className="projects-dialog-fields" disabled={save.busy}>
            <TextAreaField
              className="projects-instructions"
              aria-labelledby={heading}
              placeholder="What should the agents know?"
              rows={12}
              noResize
              maxLength={INSTRUCTIONS_CHARS}
              value={text}
              invalid={refused !== undefined}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey))
                  event.currentTarget.form?.requestSubmit();
              }}
            />
            {refused ? (
              <p className="projects-hint" role="alert">
                {refused}
              </p>
            ) : (
              <p className="projects-quiet">Every agent here takes them before its next turn.</p>
            )}
            {save.problem && <ProblemNotice problem={save.problem} />}
          </fieldset>
        </div>
        <div className="projects-dialog-actions">
          <Button variant="ghost" disabled={save.busy} onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={!changed || refused !== undefined || save.busy}
          >
            {save.busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}

/** Live items of other quarks the project holds, in the person's order, as
 * Matter draws them: what the person changes shows at once, while it saves,
 * and the list saves whole, as a form does. */
export function Gluons({ project }: { project: Project }) {
  // Each change saves in turn: a change while the last saves isn't dropped.
  const saving = useInTurn(useCall(projectsService.setGluons));
  // What the person changed last, shown until its save, the latest, settles.
  const [changed, setChanged] = useState<{ gluons: GluonRef[]; seq: number }>();
  const saves = useRef(0);
  const shown = changed?.gluons ?? project.gluons;
  return (
    <section className="projects-block" aria-label="Gluons">
      <GluonList
        held={shown}
        onChange={(gluons) => {
          const seq = ++saves.current;
          setChanged({ gluons, seq });
          // Once it saved, or couldn't, the project's own list shows.
          void saving
            .run({ project: project.id, gluons })
            .then(() => setChanged((now) => (now?.seq === seq ? undefined : now)));
        }}
        listKey={project.id}
        label="Gluons"
        holder={{ kind: "project" satisfies keyof typeof views, id: project.id }}
      />
      {saving.problem && <ProblemNotice problem={saving.problem} />}
    </section>
  );
}
