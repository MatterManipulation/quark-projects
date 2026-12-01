// What the person is asked about a project, from its row's menu or the
// window's head: its form, and whether to delete it. Drawn by whoever asked,
// on that one's computer: a row's on its own, the head's on the window's.
import { useCall } from "@matter/sdk/window";
import { ConfirmModal, ProblemNotice } from "@matter/ui";
import { projectGoes, type Store } from "../src/model.js";
import { type LiveState, projectsService } from "../src/service.js";
import { atWork } from "../src/states.js";
import { EditProjectDialog } from "./dialogs.js";
import { GoesLines } from "./parts.js";

/** The form of the project being edited, while there is one. */
export function EditAsk({
  store,
  editing,
  close,
}: {
  store: Store;
  editing: string | undefined;
  close(): void;
}) {
  const project = store.projects.find((each) => each.id === editing);
  const main = store.conversations.find((each) => each.id === project?.conversation);
  if (!project || !main) return null;
  return (
    <EditProjectDialog
      key={project.id}
      project={project}
      main={main}
      sections={store.sections}
      close={close}
    />
  );
}

/** Whether to delete the project asked about, saying what goes with it. */
export function DeleteAsk({
  computer,
  store,
  live,
  deleting,
  close,
}: {
  /** The computer it deletes on, said while several are listed: two can
   * hold a project of the same name and folder. */
  computer?: string;
  store: Store;
  live: LiveState;
  deleting: string | undefined;
  close(): void;
}) {
  const remove = useCall(projectsService.deleteProject);
  const doomed = store.projects.find((each) => each.id === deleting);
  if (!doomed) return null;
  const goes = projectGoes(
    doomed,
    atWork(
      store.conversations.filter((each) => each.project === doomed.id),
      live.agents,
    ),
    computer,
  );
  return (
    <ConfirmModal
      title={goes.title}
      body={
        <>
          <GoesLines rows={goes.rows} />
          {remove.problem && <ProblemNotice problem={remove.problem} />}
        </>
      }
      destructive
      confirmLabel="Delete"
      confirmDisabled={remove.busy}
      // Once it's gone, the window opens the project it opens shown nothing.
      onConfirm={async () => {
        const ran = await remove.run({ project: doomed.id });
        if (ran.ok) close();
      }}
      onCancel={close}
    />
  );
}
