import { Panel, type Edge, type ReactFlowInstance } from "@xyflow/react";
import { useEffect, useMemo, useRef, useState } from "react";

import { ConflictError, type Id, type NodeRefDTO } from "../../../pacts";
import {
  CanvasFrame,
  nodeTypes,
  useFlowState,
  useGraph,
  useNodeMenu,
  withBlueArrow,
  type ItemNode,
} from "./flow";
import { flowId, parseFlowId } from "./flowid";
import { useOverlays, type MenuGroup, type MenuItem, type Point } from "./overlays";
import { ReferencePicker } from "./ReferencePicker";
import { useServices, useWorkspace } from "./services";
import { useView } from "./view";

/**
 * Where the canvas looks when it opens and after a jump.
 * The opening values are kept from the first render: the canvas is rebuilt for each category.
 */
function useCanvasFocus(categoryId: Id, flow: ReactFlowInstance<ItemNode, Edge> | null) {
  const { library } = useWorkspace();
  const { focus } = useView();
  // A focus left over from a category deleted since must not stop the next one fitting its nodes.
  const jumpedTo = focus && parseFlowId(focus.id)[0] === categoryId ? focus.id : null;
  const [opening] = useState(() => ({
    focus,
    // An empty canvas must not jump to its first node: the node stays where it was put.
    fitOnOpen: Object.keys(library.categories[categoryId]?.nodes ?? {}).length > 0,
    // React Flow copies a changed `fitViewOptions` over the options of a waiting `fitView` call,
    // so the object must stay the same between renders.
    fitViewOptions: {
      maxZoom: 1,
      padding: 0.3,
      // A jump opens the canvas on its node, not on the whole category.
      nodes: jumpedTo === null ? undefined : [{ id: jumpedTo }],
    },
  }));
  // Each jump makes a new focus object. The opening fit already shows the jump that opened the canvas.
  useEffect(() => {
    if (flow && jumpedTo !== null && focus !== opening.focus)
      void flow.fitView({ nodes: [{ id: jumpedTo }], maxZoom: 1, duration: 300 });
  }, [flow, jumpedTo, focus, opening]);
  return opening;
}

/** One category to edit. */
export function CategoryEditor({ categoryId }: { categoryId: Id }) {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  const { newCategory, select } = useView();
  /** Where on the screen the reference goes, while the person picks its original. */
  const [referenceAt, setReferenceAt] = useState<Point | null>(null);
  /** The node that looks for its duplicate, and whether it stays the original. */
  const [merging, setMerging] = useState<{ node: NodeRefDTO; name: string; keeps: boolean } | null>(
    null,
  );
  const { menu, toast, rename } = useOverlays();
  const [flow, setFlow] = useState<ReactFlowInstance<ItemNode, Edge> | null>(null);
  const wrapper = useRef<HTMLElement>(null);
  const { fitOnOpen, fitViewOptions } = useCanvasFocus(categoryId, flow);

  const items = useMemo(() => [{ categoryId, x: 0, y: 0, dx: 0, dy: 0 }], [categoryId]);
  const [storeNodes, storeEdges] = useGraph(items);
  const state = useFlowState(storeNodes, storeEdges);

  /** The link a drop of these nodes would add. Nodes dragged together keep their links as they are. */
  const linkOnDrop = (dragged: ItemNode[]) => {
    const [node] = dragged;
    if (!node || dragged.length > 1) return null;
    const nodeId = parseFlowId(node.id)[1];
    return service.nearLink(categoryId, nodeId, node.position);
  };
  // React Flow clears `dragging` on a drag that is cut short too, but reports no drop then.
  const offer = linkOnDrop(state.nodes.filter((node) => node.dragging));

  /** The canvas position of a node whose centre is at `point` on the screen. */
  const nodeAt = (point: Point) => {
    const at = flow?.screenToFlowPosition(point);
    return at && { x: at.x - 90, y: at.y - 24 };
  };

  const addNodeAt = (point: Point) => {
    const at = nodeAt(point);
    if (!at) return;
    const id = flowId(categoryId, service.addNode(categoryId, at));
    select(id);
    rename({ kind: "node", id });
  };

  const addReferenceAt = (point: Point, original: NodeRefDTO) => {
    const at = nodeAt(point);
    if (!at) return;
    try {
      select(flowId(categoryId, service.addReference(categoryId, original, at)));
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      toast(error.message);
    }
  };

  const mergeWith = (other: NodeRefDTO) => {
    if (!merging) return;
    const [original, duplicate] = merging.keeps ? [merging.node, other] : [other, merging.node];
    try {
      service.mergeNodes(original, duplicate);
      const category = library.categories[duplicate.categoryId]?.name || "Untitled";
      toast(`The node in “${category}” is now a reference.`);
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      toast(error.message);
    }
  };

  const centre = (): Point | null => {
    const pane = wrapper.current?.getBoundingClientRect();
    return pane ? { x: pane.left + pane.width / 2, y: pane.top + pane.height / 2 } : null;
  };

  /** Lays the nodes out inside what the canvas shows now, then zooms out if they still run past it. */
  const arrangeToView = () => {
    const pane = wrapper.current?.getBoundingClientRect();
    if (!flow || !pane) return;
    const margin = 56;
    const from = flow.screenToFlowPosition({ x: pane.left + margin, y: pane.top + margin });
    const to = flow.screenToFlowPosition({ x: pane.right - margin, y: pane.bottom - margin });
    service.arrangeNodes(categoryId, {
      x: from.x,
      y: from.y,
      width: to.x - from.x,
      height: to.y - from.y,
    });
    // React Flow has the new positions one frame after the store has them.
    requestAnimationFrame(() => void flow.fitView({ maxZoom: flow.getZoom(), padding: 0.08 }));
  };

  const nodeMenu = useNodeMenu((at, node): MenuItem[] => [
    ...("ref" in node
      ? []
      : [true, false].map((keeps, index) => ({
          label: keeps ? "Merge a duplicate into this node…" : "Merge this node into a duplicate…",
          separated: index === 0,
          onSelect: () => setMerging({ node: at, name: node.name, keeps }),
        }))),
    {
      label: "ref" in node ? "Delete reference" : "Delete node",
      danger: true,
      separated: true,
      onSelect: () => service.deleteNode(at.categoryId, at.nodeId),
    },
  ]);

  const commands = (): MenuGroup[] => [
    {
      title: "Canvas",
      items: [
        {
          label: "New node",
          onSelect: () => {
            const at = centre();
            if (at) addNodeAt(at);
          },
        },
        { label: "New reference…", onSelect: () => setReferenceAt(centre()) },
        { label: "Arrange nodes to fit the view", onSelect: arrangeToView },
      ],
    },
  ];

  return (
    <CanvasFrame
      ref={wrapper}
      {...state}
      edges={
        offer
          ? [
              ...state.edges,
              withBlueArrow({
                id: "offer",
                source: flowId(categoryId, offer.source),
                target: flowId(categoryId, offer.target),
                className: "offer",
                selectable: false,
              }),
            ]
          : state.edges
      }
      nodeTypes={nodeTypes}
      fitView={fitOnOpen}
      fitViewOptions={fitViewOptions}
      onInit={setFlow}
      deleteKeyCode={["Backspace", "Delete"]}
      hint="Double-click or right-click the canvas to add a node. On a touch screen, use Add a node. A node on its own starts a new tree."
      nodeMenu={nodeMenu}
      commands={commands}
      onDoubleClick={(event) => {
        const { target } = event;
        if (target instanceof Element && target.classList.contains("react-flow__pane")) {
          addNodeAt({ x: event.clientX, y: event.clientY });
        }
      }}
      onPaneContextMenu={(event) => {
        event.preventDefault();
        const { clientX, clientY } = event;
        menu({ x: clientX, y: clientY }, [
          { label: "Add a node here", onSelect: () => addNodeAt({ x: clientX, y: clientY }) },
          {
            label: "Add a reference here…",
            onSelect: () => setReferenceAt({ x: clientX, y: clientY }),
          },
          { label: "Arrange nodes to fit the view", onSelect: arrangeToView },
          { label: "New category", separated: true, onSelect: newCategory },
        ]);
      }}
      onEdgeContextMenu={(event, edge) => {
        event.preventDefault();
        menu({ x: event.clientX, y: event.clientY }, [
          {
            label: "Remove this link",
            danger: true,
            onSelect: () => service.disconnect(...parseFlowId(edge.id)),
          },
        ]);
      }}
      onNodeDragStop={(_event, _node, dragged) => {
        for (const node of dragged) {
          service.updateNode(categoryId, parseFlowId(node.id)[1], node.position);
        }
        const link = linkOnDrop(dragged);
        if (link) service.connect(categoryId, link.source, link.target);
      }}
      isValidConnection={({ source, target }) =>
        service.canConnect(categoryId, parseFlowId(source)[1], parseFlowId(target)[1])
      }
      onConnect={({ source, target }) => {
        try {
          service.connect(categoryId, parseFlowId(source)[1], parseFlowId(target)[1]);
        } catch (error) {
          if (!(error instanceof ConflictError)) throw error;
          toast(error.message);
        }
      }}
      onNodesDelete={(deleted) => {
        for (const node of deleted) service.deleteNode(...parseFlowId(node.id));
      }}
      onEdgesDelete={(deleted) => {
        for (const edge of deleted) service.disconnect(...parseFlowId(edge.id));
      }}
      dialogs={
        <>
          {referenceAt && (
            <ReferencePicker
              categoryId={categoryId}
              onPick={(original) => addReferenceAt(referenceAt, original)}
              onClose={() => setReferenceAt(null)}
            />
          )}
          {merging && (
            <ReferencePicker
              categoryId={merging.node.categoryId}
              label="Choose the duplicate"
              prompt={
                merging.keeps
                  ? "Search for the duplicate that becomes a reference"
                  : "Search for the node that stays the original"
              }
              initial={merging.name}
              onPick={mergeWith}
              onClose={() => setMerging(null)}
            />
          )}
        </>
      }
    >
      <Panel position="top-left" className="canvas-actions">
        <button
          type="button"
          className="canvas-action touch-only"
          onClick={() => {
            const at = centre();
            if (at) addNodeAt(at);
          }}
        >
          Add a node
        </button>
        {storeNodes.length > 1 && (
          <button
            type="button"
            className="canvas-action"
            title="Put each node below what it requires, inside the part of the canvas you see"
            onClick={arrangeToView}
          >
            Arrange to fit
          </button>
        )}
      </Panel>
    </CanvasFrame>
  );
}
