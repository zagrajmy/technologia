import { type ChangeDTO } from "../../../pacts/saved";
import { useOverlays } from "./overlays";
import { useServices, useWorkspace } from "./services";
import { useSaveService } from "./useSaveService";

const ITEMS: Record<Exclude<ChangeDTO["what"], "name" | "theme">, string> = {
  category: "Category",
  node: "Node",
  reference: "Reference",
  text: "Text",
  edge: "Link",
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
      toast(`“${title}” matches the copy that is saved online. Nothing is saved.`);
      return true;
    }
    // A first save puts nothing out of place, so it asks nothing.
    const agreed =
      revision === null ||
      (await confirm({
        title: `Save “${title}” online?`,
        body: `${unseen ? "Another device saved this library after this device last saw it. " : ""}The save changes this in the copy that is saved online:`,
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
