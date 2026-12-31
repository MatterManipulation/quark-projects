// What a project's agents are pointed to, in its panel: files dropped or
// picked, and links pasted or written.

import { problemOf } from "@matter/sdk";
import type { QuarkClient } from "@matter/sdk/window";
import { useCall, useHere } from "@matter/sdk/window";
import { Button, ProblemNotice, TextField, Tooltip } from "@matter/ui";
import {
  type Dispatch,
  type DragEvent,
  type JSX,
  type SetStateAction,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { ITEMS_AT_ONCE, type Item, type Project, titleOf } from "../src/model.js";
import { projectsService } from "../src/service.js";
import { CloseIcon, FileIcon, LinkIcon } from "./icons.js";
import { useInTurn } from "./inTurn.js";
import type { ProblemWords } from "./parts.js";

const ITEM_ICONS: Record<Item["kind"], () => JSX.Element> = { file: FileIcon, link: LinkIcon };
const isLink = (text: string) => /^https?:\/\/\S+$/.test(text.trim());
const hasFiles = (event: DragEvent) => [...event.dataTransfer.types].includes("Files");

/** A dropped file away from the project's computer: its path is this device's. */
const FROM_ANOTHER_DEVICE: ProblemWords = {
  message: "A file from this device can't be given to a project on another computer.",
  guidance: "Add file chooses one of that computer's own files.",
};

export function ProjectItems({ project, client }: { project: Project; client: QuarkClient }) {
  const heading = useId();
  const here = useHere();
  const [dragging, setDragging] = useState(false);
  const removeItem = useCall(projectsService.removeItem);
  const addItem = useCall(projectsService.addItems);
  // The link being written, while the person adds one.
  const [link, setLink] = useState<string>();
  // A link was written, or begun, since the panel opened.
  const [wrote, setWrote] = useState(false);
  // What is added while the last saves waits its turn.
  const adding = useInTurn(addItem);
  const add = (...items: Item[]) => adding.run({ project: project.id, items });
  // Why a file or link didn't open where it lives, until one does.
  const [unopened, setUnopened] = useState<ProblemWords>();
  // Why a file wasn't taken (a chooser that couldn't open, a file from this
  // device elsewhere), until one is.
  const [untaken, setUntaken] = useState<ProblemWords>();
  const take = (paths: readonly string[]) => {
    setUntaken(undefined);
    // Together: the person may leave the project before the last is kept.
    if (paths.length > 0)
      void add(...paths.slice(0, ITEMS_AT_ONCE).map((path): Item => ({ kind: "file", path })));
  };
  const open = (item: Item) =>
    void (item.kind === "file" ? client.openPath(item.path) : client.openExternal(item.url)).then(
      () => setUnopened(undefined),
      (error: unknown) => setUnopened(problemOf(error)),
    );
  return (
    <section
      className="projects-block projects-files"
      aria-labelledby={heading}
      // A drop is offered only where one is taken: the same `here` as the drop's.
      data-dragging={(here && dragging) || undefined}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDragging(false);
        if (!here) return setUntaken(FROM_ANOTHER_DEVICE);
        take([...event.dataTransfer.files].flatMap((file) => client.pathOf(file) ?? []));
      }}
      onPaste={(event) => {
        if ((event.target as HTMLElement).closest("input, textarea")) return;
        const text = event.clipboardData.getData("text").trim();
        if (!isLink(text)) return;
        event.preventDefault();
        void add({ kind: "link", url: text });
      }}
    >
      <div className="projects-block-head">
        <h3 id={heading}>Files and links</h3>
        {link === undefined && (
          <WaysIn
            adding={addItem.busy}
            pick={() =>
              void client.pickFile({ title: "A file this project's agents see" }).then(
                (path) => take(path ? [path] : []),
                (error: unknown) => setUntaken(problemOf(error)),
              )
            }
            writeLink={() => {
              setWrote(true);
              setLink("");
            }}
            back={wrote}
          />
        )}
      </div>
      {project.items.length > 0 && (
        <ul className="projects-items">
          {project.items.map((item) => (
            <ItemRow
              key={`${item.kind}:${item.kind === "file" ? item.path : item.url}`}
              item={item}
              open={() => open(item)}
              removing={removeItem.busy}
              remove={() => void removeItem.run({ project: project.id, item })}
            />
          ))}
        </ul>
      )}
      {link === undefined ? (
        <p className="projects-quiet projects-hint-line">
          {here
            ? dragging
              ? "Drop to add to the project"
              : "Drop files or paste a link"
            : dragging
              ? "A file from this device can't be added here: use Add file."
              : "Add a file or paste a link"}
        </p>
      ) : (
        <LinkForm link={link} setLink={setLink} adding={addItem.busy} add={add} />
      )}
      {untaken && <ProblemNotice problem={untaken} />}
      {unopened && <ProblemNotice problem={unopened} />}
      {adding.problem && <ProblemNotice problem={adding.problem} />}
      {removeItem.problem && <ProblemNotice problem={removeItem.problem} />}
    </section>
  );
}

/** A file or link: it opens where it lives, and Remove shows on hover and focus. */
function ItemRow({
  item,
  open,
  removing,
  remove,
}: {
  item: Item;
  open(): void;
  removing: boolean;
  remove(): void;
}) {
  const title = titleOf(item);
  const Icon = ITEM_ICONS[item.kind];
  return (
    <li className="projects-item">
      {/* Where it is, which its name doesn't say, in Matter's Tooltip. */}
      <Tooltip label={item.kind === "file" ? item.path : item.url}>
        <button type="button" className="projects-item-open" aria-label={title} onClick={open}>
          <Icon />
          <span className="projects-item-title">{title}</span>
        </button>
      </Tooltip>
      <span className="projects-row-actions">
        <Tooltip label="Remove">
          <Button
            icon={<CloseIcon />}
            aria-label={`Remove ${title}`}
            disabled={removing}
            onClick={remove}
          />
        </Tooltip>
      </span>
    </li>
  );
}

/** The two ways to add at the heading's end.
 * `back` from writing a link, the keyboard is on Add link, where it left. */
function WaysIn({
  adding,
  pick,
  writeLink,
  back,
}: {
  adding: boolean;
  pick(): void;
  writeLink(): void;
  back: boolean;
}) {
  const link = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (back) link.current?.focus();
  }, [back]);
  return (
    <span className="projects-block-actions">
      <Tooltip label="Add file">
        <Button icon={<FileIcon />} disabled={adding} onClick={pick} />
      </Tooltip>
      <Tooltip label="Add link">
        <Button ref={link} icon={<LinkIcon />} onClick={writeLink} />
      </Tooltip>
    </span>
  );
}

/** A link being written: Add keeps it once it is a web address, and puts it
 * away once kept, unless the person has written another meanwhile; Escape or
 * Cancel puts it away. */
function LinkForm({
  link,
  setLink,
  adding,
  add,
}: {
  link: string;
  setLink: Dispatch<SetStateAction<string | undefined>>;
  adding: boolean;
  add(item: Item): Promise<{ readonly ok: boolean }>;
}) {
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  return (
    <form
      className="projects-add-link"
      onSubmit={(event) => {
        event.preventDefault();
        if (!isLink(link) || adding) return;
        const sent = link.trim();
        void add({ kind: "link", url: sent }).then((done) => {
          if (done.ok) setLink((now) => (now?.trim() === sent ? undefined : now));
        });
      }}
    >
      <TextField
        className="projects-input"
        type="url"
        aria-label="Link"
        placeholder="https://"
        value={link}
        ref={field}
        onChange={(event) => setLink(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") setLink(undefined);
        }}
      />
      <Button type="submit" variant="primary" disabled={!isLink(link) || adding}>
        Add
      </Button>
      <Button variant="ghost" onClick={() => setLink(undefined)}>
        Cancel
      </Button>
    </form>
  );
}
