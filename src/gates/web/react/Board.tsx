import { type Node, type NodeProps } from "@xyflow/react";
import { useMemo } from "react";

import type { Id } from "../../../pacts";

import {
  CanvasFrame,
  fitViewOptions,
  nodeTypes,
  useFlowState,
  useGraph,
  type ItemNode,
} from "./flow";
import { useOverlays } from "./overlays";
import { useServices, useWorkspace } from "./services";
import { useView } from "./view";

type HeadingNode = Node<{ categoryId: Id }, "heading">;

function HeadingNodeView({ data }: NodeProps<HeadingNode>) {
  const { library, view } = useWorkspace();
  const { show } = useView();
  const name = library.categories[data.categoryId]?.name || "Untitled";
  // The view of a view link has no category to open.
  if (view) return <div className="board-heading">{name}</div>;
  return (
    <button
      type="button"
      className="board-heading nodrag"
      onClick={() => show({ kind: "category", categoryId: data.categoryId })}
    >
      {name}
    </button>
  );
}

const boardNodeTypes = { ...nodeTypes, heading: HeadingNodeView };

/**
 * Every pinned category on one canvas. A person can rename a node and set its
 * labels here, and no more. In the view of a view link they can change nothing.
 */
export function Board() {
  const { library: service } = useServices();
  const { library, view } = useWorkspace();
  const { newCategory } = useView();
  const { menu } = useOverlays();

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
      nodeTypes={boardNodeTypes}
      fitView
      fitViewOptions={fitViewOptions}
      nodesDraggable={false}
      nodesConnectable={false}
      deleteKeyCode={null}
      hint={
        view
          ? "This library has no nodes."
          : "Pin a category from its menu in the sidebar to see it here."
      }
      onPaneContextMenu={(event) => {
        if (view) return;
        event.preventDefault();
        menu({ x: event.clientX, y: event.clientY }, [
          { label: "New category", onSelect: newCategory },
        ]);
      }}
    />
  );
}
