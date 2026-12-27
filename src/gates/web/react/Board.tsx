import { type Node, type NodeProps, type ReactFlowProps } from "@xyflow/react";
import { useMemo } from "react";

import type { Id } from "../../../pacts";

import { useCanvas } from "./canvas";
import {
  CanvasFrame,
  fitViewOptions,
  nodeTypes,
  useFlowState,
  useGraph,
  type ItemNode,
} from "./flow";
import { useOverlays } from "./overlays";
import { useView } from "./view";

type HeadingNode = Node<{ categoryId: Id }, "heading">;

function useHeadingName(categoryId: Id): string {
  return useCanvas().library.categories[categoryId]?.name || "Untitled";
}

/** The heading of a category. A click opens the category. */
function HeadingLinkView({ data }: NodeProps<HeadingNode>) {
  const { show } = useView();
  return (
    <button
      type="button"
      className="board-heading nodrag"
      onClick={() => show({ kind: "category", categoryId: data.categoryId })}
    >
      {useHeadingName(data.categoryId)}
    </button>
  );
}

function HeadingTextView({ data }: NodeProps<HeadingNode>) {
  return <div className="board-heading">{useHeadingName(data.categoryId)}</div>;
}

const editableNodeTypes = { ...nodeTypes, heading: HeadingLinkView };
const readOnlyNodeTypes = { ...nodeTypes, heading: HeadingTextView };

/**
 * Every pinned category on one canvas. A person can rename a node and set its
 * labels here, and no more. On a canvas that is not editable they can change nothing.
 */
export function Board() {
  return useCanvas().editable ? (
    <EditableBoard />
  ) : (
    <BoardCanvas hint="This library has no nodes." nodeTypes={readOnlyNodeTypes} />
  );
}

function EditableBoard() {
  const { newCategory } = useView();
  const { menu } = useOverlays();
  return (
    <BoardCanvas
      hint="Pin a category from its menu in the sidebar to see it here."
      nodeTypes={editableNodeTypes}
      onPaneContextMenu={(event) => {
        event.preventDefault();
        menu({ x: event.clientX, y: event.clientY }, [
          { label: "New category", onSelect: newCategory },
        ]);
      }}
    />
  );
}

function BoardCanvas({
  hint,
  nodeTypes: types,
  onPaneContextMenu,
}: Pick<ReactFlowProps<HeadingNode | ItemNode>, "nodeTypes" | "onPaneContextMenu"> & {
  hint: string;
}) {
  const { library, service } = useCanvas();

  const items = useMemo(
    () => service.board().filter(({ categoryId }) => library.categories[categoryId]),
    [service, library],
  );
  const [itemNodes, storeEdges] = useGraph(items);
  const storeNodes = useMemo<(HeadingNode | ItemNode)[]>(
    () => [
      ...items.map(({ categoryId, x, y }): HeadingNode => ({
        id: `heading:${categoryId}`,
        type: "heading",
        position: { x, y },
        data: { categoryId },
        draggable: false,
        selectable: false,
      })),
      ...itemNodes,
    ],
    [items, itemNodes],
  );

  const state = useFlowState(storeNodes, storeEdges);

  return (
    <CanvasFrame
      {...state}
      nodeTypes={types}
      fitView
      fitViewOptions={fitViewOptions}
      nodesDraggable={false}
      nodesConnectable={false}
      deleteKeyCode={null}
      hint={hint}
      onPaneContextMenu={onPaneContextMenu}
    />
  );
}
