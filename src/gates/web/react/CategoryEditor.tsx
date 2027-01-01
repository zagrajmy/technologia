import { type ReactFlowInstance } from "@xyflow/react";
import { PlusIcon } from "lucide-react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";

import { type Id } from "../../../pacts/common";
import {
  ConflictError,
  type NodeRefDTO,
  type TextSize,
  type LibraryServiceProtocol,
} from "../../../pacts/library";
import { useCanvas, useEditor } from "./canvas";
import {
  CanvasFrame,
  useFitViewOptions,
  nodeTypes,
  useFlowState,
  useGraph,
  withBlueArrow,
  type ItemNode,
  type LinkEdge,
} from "./flow";
import { flowId, linkEndNodeId, nodeFlowId, textFlowId, type FlowItem } from "./flowid";
import { useFreeArea } from "./freearea";
import { originName } from "./origin";
import {
  below,
  itemsOf,
  useOverlays,
  type MenuGroup,
  type MenuItem,
  type Point,
  type TitledGroup,
} from "./overlays";
import { ReferencePicker } from "./ReferencePicker";
import { useServices } from "./services";
import { Button } from "./ui/button";
import { useView } from "./view";

/**
 * Where the canvas looks when it opens and after a jump.
 * The opening values are kept from the first render: the canvas is rebuilt for each category.
 */
function useCanvasFocus(
  categoryId: Id,
  flow: ReactFlowInstance<ItemNode, LinkEdge> | null,
  hasItems: boolean,
) {
  const { focus } = useView();
  const fitViewOptions = useFitViewOptions();
  const { shift } = useFreeArea();
  // A focus left over from a category deleted since must not stop the next one fitting its nodes.
  const jumpedTo = focus?.categoryId === categoryId ? nodeFlowId(focus) : null;
  const [opening] = useState(() => ({
    focus,
    // An empty canvas must not jump to its first node: the node stays where it was put.
    fitOnOpen: hasItems,
    fitViewOptions: {
      ...fitViewOptions,
      // A jump opens the canvas on its node, not on the whole category.
      nodes: jumpedTo === null ? undefined : [{ id: jumpedTo }],
    },
  }));
  /** Puts the node in the middle of the part of the canvas that the panel leaves free. */
  const centreOn = useEffectEvent((id: string, duration: number) => {
    const node = flow?.getInternalNode(id);
    if (!node) return;
    const { x, y } = node.internals.positionAbsolute;
    const { width = 0, height = 0 } = node.measured;
    void flow?.setCenter(x + width / 2 + shift, y + height / 2, { zoom: 1, duration });
  });
  // Each jump makes a new focus object.
  useEffect(() => {
    if (!flow || jumpedTo === null) return;
    if (focus !== opening.focus) centreOn(jumpedTo, 300);
    // The nodes of a canvas that just opened have no size before its first fit ends.
    else void flow.fitView(opening.fitViewOptions).then(() => centreOn(jumpedTo, 0));
  }, [flow, jumpedTo, focus, opening]);
  return opening;
}

/** Gives the action that arranges the category, and the ref of the canvas that the action measures. */
function useArrange(
  categoryId: Id,
  flow: ReactFlowInstance<ItemNode, LinkEdge> | null,
  service: Pick<LibraryServiceProtocol, "arrangeNodes">,
) {
  const wrapper = useRef<HTMLElement>(null);
  const { minZoom } = useFitViewOptions();
  const { inside, padding } = useFreeArea();

  /** Lays the nodes out inside what the canvas shows now beside the panel, then zooms out if they still run past it. On a phone the zoom stops at the limit of the opening fit. */
  const arrangeToView = () => {
    const pane = wrapper.current?.getBoundingClientRect();
    if (!flow || !pane) return;
    const area = inside(pane);
    const from = flow.screenToFlowPosition({ x: area.left, y: area.top });
    const to = flow.screenToFlowPosition({ x: area.right, y: area.bottom });
    service.arrangeNodes(categoryId, {
      x: from.x,
      y: from.y,
      width: to.x - from.x,
      height: to.y - from.y,
    });
    // React Flow has the new positions one frame after the store has them.
    requestAnimationFrame(
      () =>
        void flow.fitView({
          minZoom,
          maxZoom: flow.getZoom(),
          // The margin of the area above, so a category that fits in it keeps its zoom.
          padding: padding(),
        }),
    );
  };

  return { wrapper, arrangeToView };
}

const ARRANGE_LABEL = "Arrange nodes to fit the view";

/** The button that arranges the category. A category with fewer than two nodes shows none. */
function ArrangeButton({ categoryId, onClick }: { categoryId: Id; onClick: () => void }) {
  const { library } = useCanvas();
  if (Object.keys(library.categories[categoryId]?.nodes ?? {}).length < 2) return null;
  return (
    <Button
      variant="outline"
      title="Put each node below what it requires, inside the part of the canvas you see"
      onClick={onClick}
    >
      Arrange
    </Button>
  );
}

/** Saves where a node or a text now sits. */
function moveItem(
  service: Pick<LibraryServiceProtocol, "moveNode" | "moveText">,
  item: Pick<ItemNode, "data" | "position">,
) {
  const at = item.data.item;
  if (at.kind === "text") service.moveText(at.textId, item.position);
  else service.moveNode(at.categoryId, at.nodeId, item.position);
}

/** The canvas of one category, with what every page does on it. */
function useCategoryCanvas(
  categoryId: Id,
  service: Pick<LibraryServiceProtocol, "arrangeNodes" | "moveNode" | "moveText">,
) {
  const [flow, setFlow] = useState<ReactFlowInstance<ItemNode, LinkEdge> | null>(null);
  const items = useMemo(() => [{ categoryId, dx: 0, dy: 0 }], [categoryId]);
  const [storeNodes, storeEdges] = useGraph(items);
  const opening = useCanvasFocus(categoryId, flow, storeNodes.length > 0);
  const state = useFlowState(storeNodes, storeEdges);
  const { wrapper, arrangeToView } = useArrange(categoryId, flow, service);
  /** The items a pointer drags now. */
  const dragged = useRef(new Set<string>());

  // The arrow keys move a node with no drag, so `onNodeDragStop` does not run for them.
  const onNodesChange: typeof state.onNodesChange = (changes) => {
    state.onNodesChange(changes);
    for (const change of changes) {
      if (change.type !== "position") continue;
      if (change.dragging) dragged.current.add(change.id);
      // The end of a drag reports a position too, and `onNodeDragStop` saves that one.
      else if (!dragged.current.delete(change.id) && change.position) {
        const moved = flow?.getNode(change.id);
        if (moved) moveItem(service, { data: moved.data, position: change.position });
      }
    }
  };

  const frame = {
    ...state,
    onNodesChange,
    nodeTypes,
    fitView: opening.fitOnOpen,
    fitViewOptions: opening.fitViewOptions,
    onInit: setFlow,
  };

  return { flow, wrapper, arrangeToView, frame };
}

/**
 * One category of a viewed library. A person can drag the nodes and the texts
 * and arrange the category, and the canvas changes nothing else.
 */
export function ViewedCategory({ categoryId }: { categoryId: Id }) {
  const { service } = useCanvas();
  const { menu } = useOverlays();
  const { wrapper, arrangeToView, frame } = useCategoryCanvas(categoryId, service);
  const actions: MenuItem[] = [{ label: ARRANGE_LABEL, onSelect: arrangeToView }];

  return (
    <CanvasFrame
      ref={wrapper}
      {...frame}
      nodesConnectable={false}
      deleteKeyCode={null}
      hint="This category has no nodes."
      commands={() => [{ title: "Canvas", items: actions }]}
      onPaneContextMenu={(event) => {
        event.preventDefault();
        menu({ x: event.clientX, y: event.clientY }, [{ items: actions }]);
      }}
      onNodeDragStop={(_event, _node, dragged) => {
        for (const item of dragged) moveItem(service, item);
      }}
      actions={<ArrangeButton categoryId={categoryId} onClick={arrangeToView} />}
    />
  );
}

/** One category to edit. */
export function CategoryEditor({ categoryId }: { categoryId: Id }) {
  const { library, service } = useEditor();
  const { select } = useView();
  /** Where on the screen the reference goes, while the person picks its original. */
  const [referenceAt, setReferenceAt] = useState<Point | null>(null);
  /** The node that looks for its duplicate. */
  const [merging, setMerging] = useState<NodeRefDTO | null>(null);
  /** The node that looks for a node of another category to require. */
  const [requiring, setRequiring] = useState<NodeRefDTO | null>(null);
  const { menu, toast, rename, confirm } = useOverlays();
  const { workspace } = useServices();
  const { flow, wrapper, arrangeToView, frame } = useCategoryCanvas(categoryId, service);
  const { inside } = useFreeArea();

  /** Runs the deletion and says what went, with a button that takes it back. A deletion of what is already gone has no button. */
  const deleteWithToast = (message: string, remove: () => void) => {
    const undo = workspace.stepUndo(remove);
    toast(message, undo ? { label: "Undo", onSelect: undo } : undefined);
  };

  /** Deletes a node, a reference or a text. */
  const removeItem = (at: FlowItem) => {
    if (at.kind === "text") service.deleteText(at.textId);
    else service.deleteNode(at.categoryId, at.nodeId);
  };

  /** The link a drop of these nodes would add. Nodes dragged together keep their links as they are. */
  const linkOnDrop = (dragged: ItemNode[]) => {
    const [node] = dragged;
    if (!node || dragged.length > 1) return null;
    const at = node.data.item;
    return at.kind === "node" ? service.nearLink(categoryId, at.nodeId, node.position) : null;
  };
  // React Flow clears `dragging` on a drag that is cut short too, but reports no drop then.
  const offer = linkOnDrop(frame.nodes.filter((node) => node.dragging));

  /** The canvas position of a node whose centre is at `point` on the screen. */
  const nodeAt = (point: Point) => {
    const at = flow?.screenToFlowPosition(point);
    return at && { x: at.x - 90, y: at.y - 24 };
  };

  /** Does nothing without a point, such as when the canvas is not on the screen yet. */
  const addNodeAt = (point: Point | null) => {
    const at = point && nodeAt(point);
    if (!at) return;
    const nodeId = service.addNode(categoryId, at);
    select({ kind: "node", categoryId, nodeId });
    rename({ kind: "node", id: flowId(categoryId, nodeId) });
  };

  const addTextAt = (point: Point | null, size: TextSize) => {
    const at = point && flow?.screenToFlowPosition(point);
    if (!at) return;
    const textId = service.addText(categoryId, size, at);
    select({ kind: "text", categoryId, textId });
    rename({ kind: "text", id: textFlowId(textId) });
  };

  /** Runs the action and shows a conflict as a message. Any other error goes on. */
  const toastConflict = (action: () => void) => {
    try {
      action();
    } catch (error) {
      if (!(error instanceof ConflictError)) throw error;
      toast(error.message);
    }
  };

  const addReferenceAt = (point: Point, original: NodeRefDTO) => {
    const at = nodeAt(point);
    if (!at) return;
    toastConflict(() => {
      select({ kind: "node", categoryId, nodeId: service.addReference(categoryId, original, at) });
      toast("To make it a prerequisite, drag from the dot under the reference to a node.");
    });
  };

  const requireOriginal = (original: NodeRefDTO) => {
    if (!requiring) return;
    toastConflict(() =>
      select({
        kind: "node",
        categoryId,
        nodeId: service.requireOriginal(requiring, original),
      }),
    );
  };

  /** The name a node shows now: a peer can rename it while a window is open. */
  const nameOf = (at: NodeRefDTO) => originName(service.origin(at.categoryId, at.nodeId));

  /** Asks first: the pick alone must not change two categories. */
  const mergeWith = async (duplicate: NodeRefDTO) => {
    if (!merging) return;
    const original = merging;
    const name = nameOf(original);
    const other = nameOf(duplicate);
    const category = library.categories[duplicate.categoryId]?.name || "Untitled";
    const { currentId } = workspace.state();
    const agreed = await confirm({
      title: `Merge “${other}” into “${name}”?`,
      body: `“${name}” stays a node. “${other}” in “${category}” becomes a reference to it, and its description and its labels go to “${name}”. To merge the other way, start from “${other}”.`,
      action: "Merge",
    });
    // Another tab can delete the library while the person is still being asked.
    const same = workspace.state().currentId === currentId;
    if (!agreed || !same) return;
    toastConflict(() => {
      service.mergeNodes(original, duplicate);
      toast(`The node in “${category}” is now a reference.`);
    });
  };

  const centre = (): Point | null => {
    const pane = wrapper.current?.getBoundingClientRect();
    if (!pane) return null;
    const area = inside(pane);
    return { x: area.x + area.width / 2, y: area.y + area.height / 2 };
  };

  /** The actions of a canvas item, then its deletion in a group of its own. */
  const withDelete = (items: MenuItem[], item: FlowItem, label: string): MenuGroup[] => [
    { items },
    {
      items: [
        {
          label,
          danger: true,
          onSelect: () => deleteWithToast("Deleted.", () => removeItem(item)),
        },
      ],
    },
  ];

  /** What a person can add to the canvas. Each item goes at `point`. */
  const addActions = (point: Point | null): MenuGroup[] => [
    {
      items: [
        { label: "New node", onSelect: () => addNodeAt(point) },
        { label: "New reference to another category…", onSelect: () => setReferenceAt(point) },
      ],
    },
    {
      items: [
        { label: "New heading", onSelect: () => addTextAt(point, "heading") },
        { label: "New note", onSelect: () => addTextAt(point, "note") },
      ],
    },
  ];

  const commands = (): TitledGroup[] => [
    {
      title: "Canvas",
      items: [...itemsOf(addActions(centre())), { label: ARRANGE_LABEL, onSelect: arrangeToView }],
    },
  ];

  return (
    <>
      <CanvasFrame
        ref={wrapper}
        {...frame}
        edges={
          offer
            ? [
                ...frame.edges,
                withBlueArrow({
                  id: "offer",
                  source: flowId(categoryId, offer.source),
                  target: flowId(categoryId, offer.target),
                  className: "offer",
                  selectable: false,
                }),
              ]
            : frame.edges
        }
        deleteKeyCode={["Backspace", "Delete"]}
        hint="Double-click the canvas to add a node, or use Add in the bar. A node on its own starts a new tree."
        nodeItems={(at) =>
          withDelete(
            [
              {
                label: "Require a node of another category…",
                onSelect: () => setRequiring(at),
              },
              {
                label: "Merge with a duplicate…",
                onSelect: () => setMerging(at),
              },
            ],
            { kind: "node", ...at },
            "Delete node",
          )
        }
        referenceItems={(at) => withDelete([], { kind: "node", ...at }, "Delete reference")}
        textItems={(textId) => {
          const size = library.texts[textId]?.size === "heading" ? "note" : "heading";
          return withDelete(
            [
              {
                label: size === "heading" ? "Make it a heading" : "Make it a note",
                onSelect: () => service.updateText(textId, { size }),
              },
            ],
            { kind: "text", categoryId, textId },
            "Delete text",
          );
        }}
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
          menu({ x: clientX, y: clientY }, addActions({ x: clientX, y: clientY }));
        }}
        onEdgeContextMenu={(event, edge) => {
          event.preventDefault();
          const link = edge.data;
          if (!link) return;
          menu({ x: event.clientX, y: event.clientY }, [
            {
              items: [
                {
                  label: "Remove this line",
                  danger: true,
                  onSelect: () =>
                    deleteWithToast("Line removed.", () =>
                      service.disconnect(link.categoryId, link.edgeId),
                    ),
                },
              ],
            },
          ]);
        }}
        onNodeDragStop={(_event, _node, dragged) => {
          for (const node of dragged) moveItem(service, node);
          const link = linkOnDrop(dragged);
          if (link) service.connect(categoryId, link.source, link.target);
        }}
        isValidConnection={({ source, target }) =>
          service.canConnect(categoryId, linkEndNodeId(source), linkEndNodeId(target))
        }
        onConnect={({ source, target }) => {
          toastConflict(() =>
            service.connect(categoryId, linkEndNodeId(source), linkEndNodeId(target)),
          );
        }}
        // The lines of a deleted node go with it, so one step and one message cover both.
        onDelete={({ nodes, edges }) =>
          deleteWithToast(nodes.length > 0 ? "Deleted." : "Line removed.", () => {
            for (const { data } of edges)
              if (data) service.disconnect(data.categoryId, data.edgeId);
            for (const node of nodes) removeItem(node.data.item);
          })
        }
        actions={
          <>
            <Button
              aria-haspopup="menu"
              onClick={(event) => menu(below(event.currentTarget), addActions(centre()))}
            >
              <PlusIcon aria-hidden="true" />
              Add
            </Button>
            <ArrangeButton categoryId={categoryId} onClick={arrangeToView} />
          </>
        }
      />
      {referenceAt && (
        <ReferencePicker
          categoryId={categoryId}
          hint="Type the name of a node in another category. A reference stands for that node on this canvas, so a node here can require it."
          onPick={(original) => addReferenceAt(referenceAt, original)}
          onClose={() => setReferenceAt(null)}
        />
      )}
      {requiring && (
        <ReferencePicker
          categoryId={requiring.categoryId}
          label={`Choose the node that “${nameOf(requiring)}” requires`}
          prompt={`Search for the node that “${nameOf(requiring)}” requires`}
          hint={`Type the name of a node in another category. A reference to it goes above “${nameOf(requiring)}”, with a line that makes it a prerequisite.`}
          onPick={requireOriginal}
          onClose={() => setRequiring(null)}
        />
      )}
      {merging && (
        <ReferencePicker
          categoryId={merging.categoryId}
          label={`Choose the duplicate of “${nameOf(merging)}”`}
          prompt={`Search for the duplicate of “${nameOf(merging)}”`}
          initial={service.origin(merging.categoryId, merging.nodeId)?.node.name}
          onPick={mergeWith}
          onClose={() => setMerging(null)}
        />
      )}
    </>
  );
}
