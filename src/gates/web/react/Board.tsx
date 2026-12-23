import { type Node, type NodeProps } from "@xyflow/react";
import { useMemo } from "react";

import type { Id } from "../../../pacts";

import { CanvasFrame, nodeTypes, useFlowState, useGraph, useNodeMenu, type ItemNode } from "./flow";
import { flowId } from "./flowid";
import { useOverlays } from "./overlays";
import { useServices, useWorkspace } from "./services";
import { useView } from "./view";

type HeadingNode = Node<{ categoryId: Id }, "heading">;

function HeadingNodeView({ data }: NodeProps<HeadingNode>) {
  const { library } = useWorkspace();
  const { show } = useView();
  return (
    <button
      type="button"
      className="board-heading nodrag"
      onClick={() => show({ kind: "category", categoryId: data.categoryId })}
    >
      {library.categories[data.categoryId]?.name || "Untitled"}
    </button>
  );
}

const boardNodeTypes = { ...nodeTypes, heading: HeadingNodeView };

// React Flow copies a changed `fitViewOptions` over the options of a waiting `fitView` call,
// so the object must stay the same between renders.
const fitViewOptions = { maxZoom: 1, padding: 0.3 };

/** Every pinned category on one canvas. A person can rename a node and set its labels here, and no more. */
export function Board() {
  const { library: service } = useServices();
  const { library } = useWorkspace();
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
        // No node has the empty id, so a heading has no node menu.
        id: flowId(categoryId, ""),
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
  const nodeMenu = useNodeMenu();

  return (
    <CanvasFrame
      {...state}
      nodeTypes={boardNodeTypes}
      fitView
      fitViewOptions={fitViewOptions}
      nodesDraggable={false}
      nodesConnectable={false}
      deleteKeyCode={null}
      hint="Pin a category from its menu in the sidebar to see it here."
      nodeMenu={nodeMenu}
      onPaneContextMenu={(event) => {
        event.preventDefault();
        menu({ x: event.clientX, y: event.clientY }, [
          { label: "New category", onSelect: newCategory },
        ]);
      }}
    />
  );
}
