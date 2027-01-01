import type { Id } from "../../../pacts/common";
import type { NodeRefDTO } from "../../../pacts/library";

import { useCanvas } from "./canvas";
import { nodeRow, SearchDialog } from "./SearchDialog";

/** A search through the nodes of the categories other than `categoryId`: the only nodes a reference in it can name. */
export function ReferencePicker({
  categoryId,
  label = "Choose a node to reference",
  prompt = "Search for the node to reference",
  initial,
  hint = "Type the name of a node in another category.",
  onPick,
  onClose,
}: {
  categoryId: Id;
  label?: string;
  prompt?: string;
  /** The text the search box starts with. */
  initial?: string;
  /** What the list says before the person types. */
  hint?: string;
  onPick(original: NodeRefDTO): void;
  onClose(): void;
}) {
  const { library, service } = useCanvas();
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
      message={(query, hasRows) => {
        if (hasRows) return null;
        return query.trim() === "" ? hint : `Nothing matches “${query.trim()}”.`;
      }}
    />
  );
}
