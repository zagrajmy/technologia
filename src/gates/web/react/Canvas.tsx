import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  NodeToolbar,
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
import { useEffect, useMemo, useRef, useState } from "react";

import type { View } from "./view";

import { ConflictError, type Id } from "../../../pacts";
import { EditableText } from "./EditableText";
import { Legend } from "./Legend";
import { useOverlays, type MenuItem } from "./overlays";
import { useServices, useWorkspace } from "./services";
import { Sign } from "./Sign";
import { useView } from "./view";

type SkillNode = Node<{ emphasis: "none" | "next" | "dim"; editable: boolean }, "skill">;
type HeadingNode = Node<{ categoryId: Id }, "heading">;
type FlowNode = SkillNode | HeadingNode;

// Canvas ids carry the category, so the board can hold many categories on one canvas.
const flowId = (categoryId: Id, id: Id) => `${categoryId}/${id}`;
function parseFlowId(id: string): [categoryId: Id, id: Id] {
  const cut = id.indexOf("/");
  return [id.slice(0, cut), id.slice(cut + 1)];
}

function SkillNodeView({ id, data, selected, dragging }: NodeProps<SkillNode>) {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  const [categoryId, nodeId] = parseFlowId(id);
  const node = library.categories[categoryId]?.nodes[nodeId];
  if (!node) return null;
  const labels = Object.entries(library.labels);

  return (
    <>
      <NodeToolbar isVisible={selected && !dragging} position={Position.Bottom} className="tools">
        {labels.length > 0 ? (
          <div className="tools-labels">
            {labels.map(([labelId, label]) => (
              <button
                key={labelId}
                type="button"
                className="chip"
                aria-pressed={node.labels[labelId] === true}
                onClick={() =>
                  service.setNodeLabel(categoryId, nodeId, labelId, !node.labels[labelId])
                }
              >
                <Sign label={label} />
                {label.name}
              </button>
            ))}
          </div>
        ) : (
          <p className="tools-hint">Add a label in the top right corner to mark this node.</p>
        )}
        <textarea
          aria-label="Note"
          placeholder="Add a note"
          rows={2}
          value={node.description}
          onChange={(event) =>
            service.updateNode(categoryId, nodeId, { description: event.target.value })
          }
        />
      </NodeToolbar>
      <div className={`skill ${data.emphasis}`}>
        <Handle type="target" position={Position.Top} isConnectable={data.editable} />
        <EditableText
          editKey={`node:${id}`}
          className="skill-name"
          value={node.name}
          placeholder="Untitled"
          label="Node name"
          onCommit={(name) => service.updateNode(categoryId, nodeId, { name })}
        />
        {node.description && <p className="skill-note">{node.description}</p>}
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

const nodeTypes = { skill: SkillNodeView, heading: HeadingNodeView };

/** One category to edit, or the read-only board of every pinned category. */
export function Canvas({ view }: { view: View }) {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  const { nextLabel, newCategory } = useView();
  const { menu, toast, rename } = useOverlays();
  const [flow, setFlow] = useState<ReactFlowInstance<FlowNode, Edge> | null>(null);
  const justAdded = useRef<string | null>(null);
  const editable = view.kind === "category";
  // An empty canvas must not jump to its first node: the node stays where it was put.
  const [fitOnOpen] = useState(
    () =>
      view.kind === "board" ||
      Object.keys(library.categories[view.categoryId]?.nodes ?? {}).length > 0,
  );

  const [storeNodes, storeEdges] = useMemo(() => {
    const items =
      view.kind === "board"
        ? service.board()
        : [{ categoryId: view.categoryId, x: 0, y: 0, dx: 0, dy: 0 }];
    const flowNodes: FlowNode[] = [];
    const flowEdges: Edge[] = [];
    for (const { categoryId, x, y, dx, dy } of items) {
      const category = library.categories[categoryId];
      if (!category) continue;
      const next = nextLabel === null ? null : new Set(service.nextNodes(categoryId, nextLabel));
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
        flowNodes.push({
          id: flowId(categoryId, nodeId),
          type: "skill",
          position: { x: node.x + dx, y: node.y + dy },
          data: {
            emphasis:
              next === null || node.labels[nextLabel ?? ""]
                ? "none"
                : next.has(nodeId)
                  ? "next"
                  : "dim",
            editable,
          },
        });
      }
      for (const [edgeId, edge] of Object.entries(category.edges)) {
        const leadsToNext = next?.has(edge.target) === true && nextLabel !== null;
        const fromMarked =
          leadsToNext && category.nodes[edge.source]?.labels[nextLabel ?? ""] === true;
        flowEdges.push({
          id: flowId(categoryId, edgeId),
          source: flowId(categoryId, edge.source),
          target: flowId(categoryId, edge.target),
          markerEnd: { type: MarkerType.ArrowClosed },
          animated: fromMarked,
          className: next === null ? undefined : fromMarked ? "next" : "dim",
        });
      }
    }
    return [flowNodes, flowEdges];
  }, [view, library, nextLabel, editable, service]);

  // React Flow owns positions and selection; the store wins on every other field.
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowNode>(storeNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(storeEdges);
  useEffect(() => {
    setNodes((shown) => {
      const selected = new Set(shown.filter((node) => node.selected).map((node) => node.id));
      if (justAdded.current !== null) {
        selected.clear();
        selected.add(justAdded.current);
        justAdded.current = null;
      }
      return storeNodes.map((node) => ({ ...node, selected: selected.has(node.id) }));
    });
  }, [storeNodes, setNodes]);
  useEffect(() => setEdges(storeEdges), [storeEdges, setEdges]);

  const addNodeAt = (clientX: number, clientY: number) => {
    if (!flow || view.kind !== "category") return;
    const nodeId = service.addNode(
      view.categoryId,
      flow.screenToFlowPosition({ x: clientX - 90, y: clientY - 24 }),
    );
    justAdded.current = flowId(view.categoryId, nodeId);
    rename(`node:${justAdded.current}`);
  };

  const nodeMenu = (id: string): MenuItem[] => {
    const [categoryId, nodeId] = parseFlowId(id);
    const node = library.categories[categoryId]?.nodes[nodeId];
    if (!node) return [];
    return [
      { label: "Rename", onSelect: () => rename(`node:${id}`) },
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
  };

  return (
    <main className="canvas">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView={fitOnOpen}
        fitViewOptions={{ maxZoom: 1, padding: 0.3 }}
        zoomOnDoubleClick={false}
        onInit={setFlow}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodesDraggable={editable}
        nodesConnectable={editable}
        deleteKeyCode={editable ? ["Backspace", "Delete"] : null}
        onDoubleClick={(event) => {
          const onPane = (event.target as Element).classList.contains("react-flow__pane");
          if (onPane) addNodeAt(event.clientX, event.clientY);
        }}
        onPaneContextMenu={(event) => {
          event.preventDefault();
          const { clientX, clientY } = event;
          menu({ x: clientX, y: clientY }, [
            ...(editable
              ? [{ label: "Add a node here", onSelect: () => addNodeAt(clientX, clientY) }]
              : []),
            { label: "New category", separated: editable, onSelect: newCategory },
          ]);
        }}
        onNodeContextMenu={(event, node) => {
          if (node.type !== "skill") return;
          event.preventDefault();
          menu({ x: event.clientX, y: event.clientY }, nodeMenu(node.id));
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
        <Background variant={BackgroundVariant.Lines} gap={32} />
        <Controls showInteractive={false} />
        <Panel position="top-right">
          <Legend />
        </Panel>
        {storeNodes.length === 0 && (
          <Panel position="top-center" className="coach">
            {editable
              ? "Double-click or right-click the canvas to add a node. A node on its own starts a new tree."
              : "Pin a category from its menu in the sidebar to see it here."}
          </Panel>
        )}
      </ReactFlow>
    </main>
  );
}
