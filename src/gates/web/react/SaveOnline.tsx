import { type ChangeDTO } from "../../../pacts/saved";
import { useOverlays } from "./overlays";
import { useLogin, useServices, useWorkspace } from "./services";
import { Button } from "./ui/button";
import { useBusy, useSaveService } from "./useSaveService";

const ITEMS: Record<Exclude<ChangeDTO["what"], "name" | "theme">, string> = {
  category: "Category",
  node: "Node",
  reference: "Reference",
  text: "Text",
  edge: "Line",
  label: "Label",
};

const quoted = (name: string | null) => `“${name === null ? "Missing node" : name || "Untitled"}”`;

function describe(change: ChangeDTO): string {
  switch (change.what) {
    case "theme":
      return "Theme";
    case "name":
      return `Library name: ${quoted(change.name)}`;
    case "category":
    case "label":
      return `${ITEMS[change.what]} ${quoted(change.name)}`;
    case "node":
    case "reference":
    case "text":
      return `${ITEMS[change.what]} ${quoted(change.name)} in ${quoted(change.category)}`;
    case "edge":
      return `${ITEMS.edge} ${quoted(change.name)} → ${quoted(change.target)} in ${quoted(change.category)}`;
  }
}

/** What a save or a load replaces: one line for each change. */
export function Changes({ changes }: { changes: ChangeDTO[] }) {
  return (
    <ul className="changes">
      {changes.map((change) => (
        <li key={change.id}>
          <span>{describe(change)}</span>
          <span className="change-kind">{change.kind}</span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Gives a function that saves the open library online. It lists what the save
 * changes in the saved copy and asks first. It resolves to true when the saved
 * copy then holds what the open library holds.
 */
export function useSaveOnline() {
  const { workspace } = useServices();
  const { currentId, library } = useWorkspace();
  const { confirm, toast } = useOverlays();
  const runSave = useSaveService();
  const title = library.meta.name || "Untitled library";

  return async (): Promise<boolean> => {
    const review = (await runSave(() => workspace.reviewSave()))?.value;
    if (!review) return false;
    const { revision, unseen, changes } = review;
    if (revision !== null && changes.length === 0) {
      toast(`“${title}” matches the online copy. Nothing is saved.`);
      return true;
    }
    // A first save puts nothing out of place, so it asks nothing.
    const agreed =
      revision === null ||
      (await confirm({
        title: `Save “${title}” online?`,
        body: `${unseen ? "Another device saved this library after this device last saw it. " : ""}The save changes this in the online copy:`,
        details: <Changes changes={changes} />,
        action: "Save",
      }));
    // Another tab can delete the library while the person is still being asked.
    const same = workspace.state().currentId === currentId;
    if (!agreed || !same || !(await runSave(() => workspace.saveOnline(revision)))) return false;
    toast(`“${title}” is saved online.`);
    return true;
  };
}

/**
 * What this device knows of an online copy of the open library, and the button
 * that saves the library online. Absent while no save service answers.
 */
export function SaveState() {
  const login = useLogin();
  const { libraries, currentId } = useWorkspace();
  const save = useSaveOnline();
  const { busy, act } = useBusy();
  if (!login) return null;

  // The device does not keep whose copy it saw, so the words do not say who has one.
  const sawOnlineCopy = libraries.some((ref) => ref.id === currentId && ref.revision);
  return (
    <>
      <span
        className="rounded-pill border px-3 py-1 text-sm whitespace-nowrap text-muted-foreground max-md:hidden"
        title={
          sawOnlineCopy
            ? "This device saved, loaded or checked an online copy of the library."
            : "This device knows of no online copy of the library."
        }
      >
        {sawOnlineCopy ? "Saved or loaded online" : "On this device"}
      </span>
      {login.owner && (
        <Button variant="outline" disabled={busy} onClick={() => act(save)}>
          Save online
        </Button>
      )}
    </>
  );
}
