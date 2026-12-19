import type { Id, NodeRefDTO } from "../../../pacts";

import { nodeRow, SearchDialog } from "./SearchDialog";
import { useServices, useWorkspace } from "./services";

/** A search through the nodes of the categories other than `categoryId`: the only nodes a reference in it can name. */
export function ReferencePicker({
  categoryId,
  label = "Choose a node to reference",
  prompt = "Search for the node to reference",
  initial,
  onPick,
  onClose,
}: {
  categoryId: Id;
  label?: string;
  prompt?: string;
  /** The text the search box starts with. */
  initial?: string;
  onPick(original: NodeRefDTO): void;
  onClose(): void;
}) {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  return (
    <SearchDialog
      label={label}
      prompt={prompt}
      initial={initial}
      onClose={onClose}
      sections={(query) => [
        {
          title: "Nodes",
          rows: service
            .search(query)
            .nodes.filter((hit) => hit.categoryId !== categoryId)
            .map((hit) => nodeRow(library, hit, () => onPick(hit)))
            .filter((row) => row !== null),
        },
      ]}
      empty={(query) =>
        query.trim() === ""
          ? "Type the name of a node in another category."
          : `Nothing matches “${query.trim()}”.`
      }
    />
  );
}
