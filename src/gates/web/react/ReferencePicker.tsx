import type { Id, NodeRefDTO } from "../../../pacts";

import { nodeRow, SearchDialog } from "./SearchDialog";
import { useServices, useWorkspace } from "./services";

/** A search through the nodes of the other categories, to choose the original of a reference in `categoryId`. */
export function ReferencePicker({
  categoryId,
  onPick,
  onClose,
}: {
  categoryId: Id;
  onPick(original: NodeRefDTO): void;
  onClose(): void;
}) {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  const prompt = "Search for the node to reference";

  return (
    <SearchDialog
      label="Choose a node to reference"
      prompt={prompt}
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
