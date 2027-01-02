import type { AgentEngine } from "@matter/sdk";
import { problemOf } from "@matter/sdk";
import type { QuarkClient } from "@matter/sdk/window";
import { useCall, useRead } from "@matter/sdk/window";
import {
  Button,
  MenuField,
  ModalBackdrop,
  ModalPanel,
  ProblemNotice,
  TextAreaField,
  TextField,
  useInHand,
  useSidebar,
} from "@matter/ui";
import * as Schema from "effect/Schema";
import { useId, useState } from "react";
import {
  type Conversation,
  headOf,
  INSTRUCTIONS_CHARS,
  instructionsSchema,
  NAME_CHARS,
  type Project,
  type Section,
} from "../src/model.js";
import { type OfferedEngine as Offered, projectsService } from "../src/service.js";
import { FolderIcon } from "./icons.js";
import type { ProblemWords } from "./parts.js";

/** Limits stay beside the choice they constrain. */
function engineLimits(engine: Offered): string {
  return [
    engine.fork === "same-folder" && "New chats from here stay in the same folder",
    engine.asksEveryTime && "Under Decides when to ask, each change still asks",
  ]
    .filter(Boolean)
    .join(". ");
}

/** The person's default agent, as the menu offers it: the one Matter's own
 * conversation uses, whichever that is when the project is made. */
export const DEFAULT_AGENT = "default";
export type AgentPick = AgentEngine | typeof DEFAULT_AGENT;

/** The agent the main agent runs on ("Agent", as Matter's own menu says):
 * the person's default first, then each Matter offers by the name Matter
 * lists it under; the chosen one's limits under it. The menu is as wide as
 * its choice, at the row's end. */
function EngineChoice({
  value,
  onChange,
  engines,
}: {
  engines: readonly Offered[];
  value: AgentPick;
  onChange(engine: AgentPick): void;
}) {
  const chosen = engines.find((each) => each.id === value);
  const hint =
    value === DEFAULT_AGENT
      ? "The agent Matter's own conversation uses"
      : chosen && engineLimits(chosen);
  return (
    <div className="projects-field">
      <div className="projects-field-row">
        <span className="projects-label">Agent</span>
        <MenuField
          label="Agent"
          value={value}
          // Each by its name alone: the chosen one's limits are said under it.
          options={[
            { value: DEFAULT_AGENT, label: "Your default" },
            ...engines.map((each) => ({ value: each.id, label: each.name })),
          ]}
          onChange={(picked) => onChange(picked as AgentPick)}
        />
      </div>
      {hint && <small className="projects-hint">{hint}</small>}
    </div>
  );
}

/** The section a project goes in: one there is, picked, or a new name; left empty, none. */
function SectionField({
  sections,
  value,
  onChange,
}: {
  sections: readonly Section[];
  value: string;
  onChange(section: string): void;
}) {
  const field = useId();
  const names = useId();
  const hint = useId();
  return (
    <div className="projects-field">
      <label className="projects-label" htmlFor={field}>
        Section
      </label>
      <TextField
        id={field}
        className="projects-input"
        aria-describedby={hint}
        list={names}
        placeholder="None"
        autoComplete="off"
        value={value}
        maxLength={NAME_CHARS}
        onChange={(event) => onChange(event.target.value)}
      />
      <datalist id={names}>
        {sections.map((each) => (
          <option key={each.id} value={each.name} />
        ))}
      </datalist>
      <small id={hint} className="projects-hint">
        A heading in the {useInHand() ? "list" : "sidebar"} that groups projects
      </small>
    </div>
  );
}

/** A folder's own name, as a person names it, on any platform. */
export const folderBase = (folder: string) => folder.split(/[\\/]/).filter(Boolean).at(-1) ?? "";

/** A project's name from its folder's: words for its dashes and underscores, the first capitalised. */
export function nameFromFolder(folder: string): string {
  const base = folderBase(folder);
  const words = base.replace(/[-_.]+/g, " ").trim();
  return words ? headOf(`${words[0]?.toUpperCase()}${words.slice(1)}`, NAME_CHARS) : "";
}

/** A new project: the folder its agents work in, its name, its main agent's
 * engine, and the section and the person's instructions, which can wait. */
export function NewProjectDialog({
  computer,
  sections,
  client,
  onClose,
  onCreated,
}: {
  /** The computer it is made on, named while the window lists several. */
  computer: string | undefined;
  /** Those there are, to pick from; another name makes one. */
  sections: readonly Section[];
  client: QuarkClient;
  onClose(): void;
  onCreated(project: string): void;
}) {
  const heading = useId();
  const nameField = useId();
  const instructionsField = useId();
  const [folder, setFolder] = useState("");
  const [name, setName] = useState<string>();
  // The person's default until they pick another.
  const [engine, setEngine] = useState<AgentPick>(DEFAULT_AGENT);
  const offered = useRead(projectsService.engines);
  const engines = offered.kind === "ready" ? offered.value : [];
  const [section, setSection] = useState("");
  const [instructions, setInstructions] = useState("");
  const create = useCall(projectsService.createProject);
  // The folder's name until the person writes one.
  const shownName = name ?? nameFromFolder(folder);
  const refused = Schema.is(instructionsSchema)(instructions.trim())
    ? undefined
    : "Use at most 8000 characters, with line breaks between paragraphs.";
  // The main agent goes by its agent's name (on the default, the one Matter
  // picks, which Projects names it by); Edit project renames it.
  const mainName = engines.find((each) => each.id === engine)?.name;
  const ready =
    shownName.trim() !== "" && engines.length > 0 && folder !== "" && refused === undefined;
  const { picked } = useSidebar();
  const hand = useInHand();
  const changed =
    folder !== "" ||
    engine !== DEFAULT_AGENT ||
    [shownName, section, instructions].some((each) => each.trim() !== "");
  return (
    <ModalBackdrop
      onClose={onClose}
      label="Close New project"
      // In the hand what the person wrote holds it open: Cancel puts it away.
      dismissible={!create.busy && !(hand && changed)}
    >
      <ModalPanel
        as="form"
        width="medium"
        aria-labelledby={heading}
        className="projects-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready || create.busy) return;
          void create
            .run({
              name: shownName.trim(),
              ...(engine === DEFAULT_AGENT
                ? {}
                : {
                    engine,
                    ...(mainName ? { mainName: headOf(mainName.trim(), NAME_CHARS) } : {}),
                  }),
              folder,
              instructions: instructions.trim(),
              ...(section.trim() ? { section: section.trim() } : {}),
            })
            .then((created) => {
              if (!created.ok) return;
              if (hand) picked();
              onCreated(created.value.id);
              onClose();
            });
        }}
      >
        <h2 id={heading}>{computer ? `New project · ${computer}` : "New project"}</h2>
        {/* What is being saved can't be written over meanwhile: its answer closes the form. */}
        <div className="projects-dialog-body">
          <fieldset className="projects-dialog-fields" disabled={create.busy}>
            <FolderField folder={folder} setFolder={setFolder} client={client} />
            <div className="projects-field">
              <label className="projects-label" htmlFor={nameField}>
                Name
              </label>
              <TextField
                id={nameField}
                className="projects-input"
                value={shownName}
                maxLength={NAME_CHARS}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <AgentRow engine={engine} setEngine={setEngine} offered={offered} />
            <SectionField sections={sections} value={section} onChange={setSection} />
            <div className="projects-field">
              <label className="projects-label" htmlFor={instructionsField}>
                Instructions
              </label>
              <TextAreaField
                id={instructionsField}
                className="projects-instructions projects-instructions-first"
                placeholder="What should the agents know?"
                rows={5}
                maxLength={INSTRUCTIONS_CHARS}
                value={instructions}
                invalid={refused !== undefined}
                onChange={(event) => setInstructions(event.target.value)}
              />
              {refused && (
                <p className="projects-hint" role="alert">
                  {refused}
                </p>
              )}
            </div>
            {create.problem && <ProblemNotice problem={create.problem} />}
          </fieldset>
        </div>
        <div className="projects-dialog-actions">
          <Button variant="ghost" onClick={onClose} disabled={create.busy}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!ready || create.busy}>
            {create.busy ? "Creating…" : "Create"}
          </Button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}

/** The folder a new project's agents work in: chosen, then shown by its end. */
function FolderField({
  folder,
  setFolder,
  client,
}: {
  folder: string;
  setFolder(folder: string): void;
  client: QuarkClient;
}) {
  // Why the chooser didn't open, until it does.
  const [unchosen, setUnchosen] = useState<ProblemWords>();
  return (
    <div className="projects-field">
      <span className="projects-label">Folder</span>
      <button
        type="button"
        className="projects-folder-pick"
        data-empty={folder === "" || undefined}
        onClick={() =>
          void client.pickDirectory("Where this project's agents work").then(
            (picked) => {
              setUnchosen(undefined);
              if (picked) setFolder(picked);
            },
            (error: unknown) => setUnchosen(problemOf(error)),
          )
        }
      >
        <FolderIcon />
        {folder ? (
          <>
            <span className="projects-folder-path">
              <bdi>{folder}</bdi>
            </span>
            <span className="projects-link">Change</span>
          </>
        ) : (
          "Choose the folder its agents work in"
        )}
      </button>
      {unchosen && <ProblemNotice problem={unchosen} />}
    </div>
  );
}

/** The agent the main agent runs on, from those Matter offers. */
function AgentRow({
  engine,
  setEngine,
  offered,
}: {
  engine: AgentPick;
  setEngine(engine: AgentPick): void;
  offered: ReturnType<typeof useRead<void, readonly Offered[], never>>;
}) {
  return (
    <div className="projects-name-row">
      {offered.kind === "ready" && offered.value.length > 0 && (
        <EngineChoice engines={offered.value} value={engine} onChange={setEngine} />
      )}
      {offered.kind === "failed" && <ProblemNotice problem={offered.problem} />}
      {offered.kind === "loading" && <p role="status">Loading agents…</p>}
      {offered.kind === "ready" && offered.value.length === 0 && (
        <p role="status">No agents are available. Check Matter’s agent settings.</p>
      )}
    </div>
  );
}

/** A project's names and section, saved together when the person says: what
 * they wrote holds it open, Cancel puts it away. Its instructions have their
 * own dialog; its folder and engine stay as its agents work with them. */
export function EditProjectDialog({
  project,
  main,
  sections,
  close,
}: {
  project: Project;
  /** Its main conversation, under the main agent's name. */
  main: Conversation;
  sections: readonly Section[];
  close(): void;
}) {
  const heading = useId();
  const nameField = useId();
  const mainField = useId();
  const held = sections.find((each) => each.id === project.section)?.name ?? "";
  // Until the person writes one, each as it stands now: what another window
  // changed meanwhile isn't theirs to undo.
  const [typedName, setName] = useState<string>();
  const [typedMain, setMainName] = useState<string>();
  const [typedSection, setSection] = useState<string>();
  const name = typedName ?? project.name;
  const mainName = typedMain ?? main.name;
  const section = typedSection ?? held;
  const save = useCall(projectsService.editProject);
  const changed =
    name.trim() !== project.name || mainName.trim() !== main.name || section.trim() !== held;
  const ready = changed && name.trim() !== "" && mainName.trim() !== "" && !save.busy;
  return (
    <ModalBackdrop onClose={close} label="Close Edit project" dismissible={!changed && !save.busy}>
      <ModalPanel
        as="form"
        width="medium"
        aria-labelledby={heading}
        className="projects-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready) return;
          void save
            .run({
              project: project.id,
              name: name.trim(),
              mainName: mainName.trim(),
              section: section.trim() || null,
            })
            .then((done) => {
              if (done.ok) close();
            });
        }}
      >
        <h2 id={heading}>Edit project</h2>
        {/* What is being saved can't be written over meanwhile: its answer closes the form. */}
        <div className="projects-dialog-body">
          <fieldset className="projects-dialog-fields" disabled={save.busy}>
            <div className="projects-field">
              <label className="projects-label" htmlFor={nameField}>
                Name
              </label>
              <TextField
                id={nameField}
                className="projects-input"
                value={name}
                maxLength={NAME_CHARS}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <div className="projects-field">
              <label className="projects-label" htmlFor={mainField}>
                Main agent
              </label>
              <TextField
                id={mainField}
                className="projects-input"
                value={mainName}
                maxLength={NAME_CHARS}
                onChange={(event) => setMainName(event.target.value)}
              />
            </div>
            <SectionField sections={sections} value={section} onChange={setSection} />
            {save.problem && <ProblemNotice problem={save.problem} />}
          </fieldset>
        </div>
        <div className="projects-dialog-actions">
          <Button variant="ghost" disabled={save.busy} onClick={close}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={!ready}>
            {save.busy ? "Saving…" : "Save"}
          </Button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}

/** A name asked for: a new section's, or a new one for what has it already. */
export function NameDialog({
  title,
  field,
  name: was = "",
  confirm,
  close,
  submit,
}: {
  title: string;
  /** What its field is called. */
  field: string;
  /** The name it has now. */
  name?: string;
  /** What its button says. */
  confirm: string;
  close(): void;
  submit(name: string): void;
}) {
  const [name, setName] = useState(was);
  const heading = useId();
  const send = () => {
    const words = name.trim();
    if (!words) return;
    close();
    if (words !== was) submit(words);
  };
  return (
    <ModalBackdrop onClose={close} label={`Close ${title}`}>
      <ModalPanel
        as="form"
        width="narrow"
        aria-labelledby={heading}
        className="projects-dialog"
        onSubmit={(event) => {
          event.preventDefault();
          send();
        }}
      >
        <h2 id={heading}>{title}</h2>
        <div className="projects-dialog-body">
          <TextField
            aria-label={field}
            maxLength={NAME_CHARS}
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
              event.preventDefault();
              send();
            }}
          />
        </div>
        <div className="projects-dialog-actions">
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" disabled={!name.trim()}>
            {confirm}
          </Button>
        </div>
      </ModalPanel>
    </ModalBackdrop>
  );
}
