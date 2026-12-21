import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  Panel,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import type { View } from "./view";

import { ConflictError, type Id, type PaletteDTO } from "../../../pacts";
import { CommandMenu } from "./CommandMenu";
import { EditableText } from "./EditableText";
import { flowId, parseFlowId } from "./flowid";
import { useOverlays, type MenuGroup, type MenuItem } from "./overlays";
import { useServices, useWorkspace } from "./services";
import { Sign } from "./Sign";
import { useView } from "./view";

/** How a node stands to the selected node: it is required by it, or unlocked by it. */
type Relation = "requires" | "unlocks";
type SkillNode = Node<
  { emphasis: "none" | "next" | "dim"; relation: Relation | null; editable: boolean },
  "skill"
>;
type HeadingNode = Node<{ categoryId: Id }, "heading">;
type FlowNode = SkillNode | HeadingNode;

function SkillNodeView({ id, data }: NodeProps<SkillNode>) {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  const [categoryId, nodeId] = parseFlowId(id);
  const node = library.categories[categoryId]?.nodes[nodeId];
  if (!node) return null;

  return (
    <>
      <div className={`skill ${data.emphasis} ${data.relation ?? ""}`}>
        <Handle type="target" position={Position.Top} isConnectable={data.editable} />
        <EditableText
          editKey={{ kind: "node", id }}
          className="skill-name"
          value={node.name}
          placeholder="Untitled"
          label="Node name"
          onCommit={(name) => service.updateNode(categoryId, nodeId, { name })}
        />
        <div className="stickers">
          {Object.keys(node.labels).map((labelId) => {
            const label = library.labels[labelId];
            return label && <Sign key={labelId} label={label} named />;
          })}
        </div>
        <Handle type="source" position={Position.Bottom} isConnectable={data.editable} />
      </div>
    </>
  );
}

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

/** The CSS variables that paint the canvas with a theme. Nothing when the canvas follows the device. */
function themeStyle(colours: PaletteDTO["colours"]): CSSProperties | undefined {
  if (!colours) return undefined;
  const variables: Record<`--${string}`, string> = {
    "--canvas": colours.background,
    "--grid": `color-mix(in srgb, ${colours.link} 25%, ${colours.background})`,
    "--node": colours.node,
    "--node-ink": colours.text,
    "--link": colours.link,
    "--on-canvas": colours.ink,
    "--selected": colours.selected,
    "--requires": colours.requires,
    "--unlocks": colours.unlocks,
  };
  return variables;
}

const nodeTypes = { skill: SkillNodeView, heading: HeadingNodeView };

/**
 * Where the canvas looks when it opens and after a jump.
 * The opening values are kept from the first render: the canvas is rebuilt for each category.
 */
function useCanvasFocus(view: View, flow: ReactFlowInstance<FlowNode, Edge> | null) {
  const { library } = useWorkspace();
  const { focus } = useView();
  // A focus left over from a category deleted since must not stop the next one fitting its nodes.
  const jumpedTo =
    focus && view.kind === "category" && parseFlowId(focus.id)[0] === view.categoryId
      ? focus.id
      : null;
  const [opening] = useState(() => ({
    focus,
    // An empty canvas must not jump to its first node: the node stays where it was put.
    fitOnOpen:
      view.kind === "board" ||
      Object.keys(library.categories[view.categoryId]?.nodes ?? {}).length > 0,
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

/** The arrowhead takes its colour from the link, not from the style sheet. */
const withBlueArrow = (edge: Edge): Edge => ({
  ...edge,
  markerEnd: { type: MarkerType.ArrowClosed, color: "var(--blue)" },
});

/** The items from the store, with the selection of the same items that are shown now. */
function keepSelection<T extends { id: string; selected?: boolean }>(shown: T[], fresh: T[]): T[] {
  const kept = new Set(shown.filter((item) => item.selected).map((item) => item.id));
  return fresh.map((item) => ({ ...item, selected: kept.has(item.id) }));
}

/** One category to edit, or the read-only board of every pinned category. */
export function Canvas({ view }: { view: View }) {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  const { nextLabel, newCategory, selected, select, commandsOpen } = useView();
  const { menu, toast, rename } = useOverlays();
  const [flow, setFlow] = useState<ReactFlowInstance<FlowNode, Edge> | null>(null);
  const wrapper = useRef<HTMLElement>(null);
  const { fitOnOpen, fitViewOptions } = useCanvasFocus(view, flow);
  const editable = view.kind === "category";
  const style = themeStyle(service.palette().colours);

  const [storeNodes, storeEdges] = useMemo(() => {
    // Worked out once for the selection, keyed by flow id, for the nodes and the links.
    const relations = new Map<string, Relation>();
    if (selected !== null) {
      const [categoryId, nodeId] = parseFlowId(selected);
      const { requires, unlocks } = service.neighbours(categoryId, nodeId);
      for (const id of requires) relations.set(flowId(categoryId, id), "requires");
      for (const id of unlocks) relations.set(flowId(categoryId, id), "unlocks");
    }
    const items =
      view.kind === "board"
        ? service.board()
        : [{ categoryId: view.categoryId, x: 0, y: 0, dx: 0, dy: 0 }];
    const flowNodes: FlowNode[] = [];
    const flowEdges: Edge[] = [];
    for (const { categoryId, x, y, dx, dy } of items) {
      const category = library.categories[categoryId];
      if (!category) continue;
      const steps = nextLabel === null ? null : service.nextSteps(categoryId, nextLabel);
      const nextNodes = new Set(steps?.nodes);
      const nextEdges = new Set(steps?.edges);
      if (!editable) {
        flowNodes.push({
          id: flowId(categoryId, ""),
          type: "heading",
          position: { x, y },
          data: { categoryId },
          draggable: false,
          selectable: false,
        });
      }
      for (const [nodeId, node] of Object.entries(category.nodes)) {
        const id = flowId(categoryId, nodeId);
        const marked = nextLabel !== null && node.labels[nextLabel] === true;
        flowNodes.push({
          id,
          type: "skill",
          position: { x: node.x + dx, y: node.y + dy },
          data: {
            emphasis: steps === null || marked ? "none" : nextNodes.has(nodeId) ? "next" : "dim",
            relation: relations.get(id) ?? null,
            editable,
          },
        });
      }
      // A link of the selected node takes the colour of the node at its other end:
      // one colour for what the node requires, another for what it unlocks.
      for (const [edgeId, edge] of Object.entries(category.edges)) {
        const source = flowId(categoryId, edge.source);
        const target = flowId(categoryId, edge.target);
        const relation =
          source === selected
            ? relations.get(target)
            : target === selected
              ? relations.get(source)
              : undefined;
        const step = steps === null ? undefined : nextEdges.has(edgeId) ? "next" : "dim";
        flowEdges.push({
          id: flowId(categoryId, edgeId),
          source,
          target,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            ...(relation && { color: `var(--${relation})` }),
          },
          animated: step === "next",
          className: [step, relation].filter(Boolean).join(" ") || undefined,
        });
      }
    }
    return [flowNodes, flowEdges];
  }, [view, library, nextLabel, editable, service, selected]);

  // React Flow owns positions and selection; the store wins on every other field.
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(storeNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(storeEdges);
  useEffect(() => {
    setNodes((shown) => keepSelection(shown, storeNodes));
  }, [storeNodes, setNodes]);
  useEffect(() => {
    setEdges((shown) => keepSelection(shown, storeEdges));
  }, [storeEdges, setEdges]);
  const shownEdges = edges.map((edge) => (edge.selected ? withBlueArrow(edge) : edge));

  /** The link a drop of these nodes would add. Nodes dragged together keep their links as they are. */
  const linkOnDrop = (dragged: FlowNode[]) => {
    const [node] = dragged;
    if (!node || dragged.length > 1) return null;
    const [categoryId, nodeId] = parseFlowId(node.id);
    const link = service.nearLink(categoryId, nodeId, node.position);
    return link && { categoryId, ...link };
  };
  // React Flow clears `dragging` on a drag that is cut short too, but reports no drop then.
  const offer = linkOnDrop(nodes.filter((node) => node.dragging));

  // The side panel and a new node can ask for a node: this selects it here.
  useEffect(() => {
    if (selected === null) return;
    setNodes((shown) =>
      shown.every((node) => (node.selected === true) === (node.id === selected))
        ? shown
        : shown.map((node) => ({ ...node, selected: node.id === selected })),
    );
  }, [selected, setNodes]);
  const onSelectionChange = useCallback(
    ({ nodes: chosen }: { nodes: FlowNode[] }) => {
      const skills = chosen.filter((node) => node.type === "skill");
      select(skills.length === 1 ? (skills[0]?.id ?? null) : null);
    },
    [select],
  );

  const addNodeAt = (clientX: number, clientY: number) => {
    if (!flow || view.kind !== "category") return;
    const at = flow.screenToFlowPosition({ x: clientX, y: clientY });
    const nodeId = service.addNode(view.categoryId, { x: at.x - 90, y: at.y - 24 });
    const id = flowId(view.categoryId, nodeId);
    select(id);
    rename({ kind: "node", id });
  };

  /** Lays the nodes out inside what the canvas shows now, then zooms out if they still run past it. */
  const arrangeToView = () => {
    const pane = wrapper.current?.getBoundingClientRect();
    if (!flow || !pane || view.kind !== "category") return;
    const margin = 56;
    const from = flow.screenToFlowPosition({ x: pane.left + margin, y: pane.top + margin });
    const to = flow.screenToFlowPosition({ x: pane.right - margin, y: pane.bottom - margin });
    service.arrangeNodes(view.categoryId, {
      x: from.x,
      y: from.y,
      width: to.x - from.x,
      height: to.y - from.y,
    });
    // React Flow has the new positions one frame after the store has them.
    requestAnimationFrame(() => void flow.fitView({ maxZoom: flow.getZoom(), padding: 0.08 }));
  };

  const nodeMenu = (id: string): MenuGroup | null => {
    const [categoryId, nodeId] = parseFlowId(id);
    const node = library.categories[categoryId]?.nodes[nodeId];
    if (!node) return null;
    const items: MenuItem[] = [
      { label: "Rename", onSelect: () => rename({ kind: "node", id }) },
      ...Object.entries(library.labels).map(([labelId, label], index) => ({
        label: label.name,
        checked: node.labels[labelId] === true,
        separated: index === 0,
        onSelect: () => service.setNodeLabel(categoryId, nodeId, labelId, !node.labels[labelId]),
      })),
      ...(editable
        ? [
            {
              label: "Delete node",
              danger: true,
              separated: true,
              onSelect: () => service.deleteNode(categoryId, nodeId),
            },
          ]
        : []),
    ];
    return { title: `Node: ${node.name || "Untitled"}`, items };
  };

  const commandGroups = (): MenuGroup[] => {
    const groups: MenuGroup[] = [];
    if (editable) {
      groups.push({
        title: "Canvas",
        items: [
          {
            label: "New node",
            onSelect: () => {
              const pane = wrapper.current?.getBoundingClientRect();
              if (pane) addNodeAt(pane.left + pane.width / 2, pane.top + pane.height / 2);
            },
          },
          { label: "Arrange nodes to fit the view", onSelect: arrangeToView },
        ],
      });
    }
    const node = selected === null ? null : nodeMenu(selected);
    if (node) groups.push(node);
    return groups;
  };

  return (
    <main className="canvas" ref={wrapper}>
      <ReactFlow
        nodes={nodes}
        edges={
          offer
            ? [
                ...shownEdges,
                withBlueArrow({
                  id: "offer",
                  source: flowId(offer.categoryId, offer.source),
                  target: flowId(offer.categoryId, offer.target),
                  className: "offer",
                  selectable: false,
                }),
              ]
            : shownEdges
        }
        nodeTypes={nodeTypes}
        style={style}
        fitView={fitOnOpen}
        fitViewOptions={fitViewOptions}
        minZoom={0.1}
        zoomOnDoubleClick={false}
        onInit={setFlow}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onSelectionChange={onSelectionChange}
        nodesDraggable={editable}
        nodesConnectable={editable}
        deleteKeyCode={editable ? ["Backspace", "Delete"] : null}
        onDoubleClick={(event) => {
          const { target } = event;
          if (target instanceof Element && target.classList.contains("react-flow__pane")) {
            addNodeAt(event.clientX, event.clientY);
          }
        }}
        onPaneContextMenu={(event) => {
          event.preventDefault();
          const { clientX, clientY } = event;
          menu({ x: clientX, y: clientY }, [
            ...(editable
              ? [
                  { label: "Add a node here", onSelect: () => addNodeAt(clientX, clientY) },
                  { label: "Arrange nodes to fit the view", onSelect: arrangeToView },
                ]
              : []),
            { label: "New category", separated: editable, onSelect: newCategory },
          ]);
        }}
        onNodeContextMenu={(event, node) => {
          if (node.type !== "skill") return;
          event.preventDefault();
          menu({ x: event.clientX, y: event.clientY }, nodeMenu(node.id)?.items ?? []);
        }}
        onEdgeContextMenu={(event, edge) => {
          if (!editable) return;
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
            const [categoryId, nodeId] = parseFlowId(node.id);
            service.updateNode(categoryId, nodeId, node.position);
          }
          const link = linkOnDrop(dragged);
          if (link) service.connect(link.categoryId, link.source, link.target);
        }}
        isValidConnection={({ source, target }) => {
          const [categoryId, sourceId] = parseFlowId(source);
          return service.canConnect(categoryId, sourceId, parseFlowId(target)[1]);
        }}
        onConnect={({ source, target }) => {
          const [categoryId, sourceId] = parseFlowId(source);
          try {
            service.connect(categoryId, sourceId, parseFlowId(target)[1]);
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
      >
        {library.theme.grid && <Background variant={BackgroundVariant.Lines} gap={32} />}
        <Controls showInteractive={false} />
        {editable && (
          <Panel position="top-left" className="canvas-actions">
            <button
              type="button"
              className="canvas-action touch-only"
              onClick={() => {
                const pane = wrapper.current?.getBoundingClientRect();
                if (pane) addNodeAt(pane.left + pane.width / 2, pane.top + pane.height / 2);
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
        )}
        {storeNodes.length === 0 && (
          <Panel position="top-center" className="coach">
            {editable
              ? "Double-click or right-click the canvas to add a node. On a touch screen, use Add a node. A node on its own starts a new tree."
              : "Pin a category from its menu in the sidebar to see it here."}
          </Panel>
        )}
      </ReactFlow>
      {commandsOpen && <CommandMenu canvas={commandGroups} />}
    </main>
  );
}
