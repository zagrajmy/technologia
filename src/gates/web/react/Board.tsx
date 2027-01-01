import { type Node, type NodeProps, type ReactFlowProps } from "@xyflow/react";
import { useMemo } from "react";

import type { Id } from "../../../pacts/common";

import { useNewCategory } from "./actions";
import { useCanvas } from "./canvas";
import {
  CanvasFrame,
  useFitViewOptions,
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
function HeadingView({ data }: NodeProps<HeadingNode>) {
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

const boardNodeTypes = { ...nodeTypes, heading: HeadingView };

/**
 * Every pinned category on one canvas. On the canvas a person can rename a node,
 * set its labels and edit a text, and no more. On a canvas that is not editable they can change nothing.
 */
export function Board() {
  return useCanvas().editable ? (
    <EditableBoard />
  ) : (
    <BoardCanvas hint="No category of this library is pinned to the board." />
  );
}

function EditableBoard() {
  const newCategory = useNewCategory();
  const { menu } = useOverlays();
  return (
    <BoardCanvas
      hint="Pin a category from its menu in the sidebar to see it here."
      onPaneContextMenu={(event) => {
        event.preventDefault();
        menu({ x: event.clientX, y: event.clientY }, [
          { items: [{ label: "New category", onSelect: newCategory }] },
        ]);
      }}
    />
  );
}

function BoardCanvas({
  hint,
  onPaneContextMenu,
}: Pick<ReactFlowProps<HeadingNode | ItemNode>, "onPaneContextMenu"> & {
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
  const fitViewOptions = useFitViewOptions();

  return (
    <CanvasFrame
      {...state}
      nodeTypes={boardNodeTypes}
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
