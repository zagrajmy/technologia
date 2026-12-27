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
  type ReactFlowProps,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, type CSSProperties, type Ref } from "react";

import type { BoardCategoryDTO, NodeDTO, NodeRefDTO, PaletteDTO } from "../../../pacts";

import { useCanvas, useSelection } from "./canvas";
import { CommandMenu } from "./CommandMenu";
import { EditableText } from "./EditableText";
import { flowId, parseFlowId } from "./flowid";
import { originName } from "./origin";
import { useOverlays, type MenuGroup, type MenuItem } from "./overlays";
import { Sign } from "./Sign";
import { useView } from "./view";

/** How a node stands to the selected node: it is required by it, or unlocked by it. */
type Relation = "requires" | "unlocks";
interface SkillData extends Record<string, unknown> {
  emphasis: "none" | "next" | "dim";
  relation: Relation | null;
}
type SkillNode = Node<SkillData, "skill">;
type ReferenceNode = Node<SkillData, "reference">;
/** A node or a reference of a category, as the canvas holds it. */
export type ItemNode = SkillNode | ReferenceNode;

const skillClass = (kind: string, { emphasis, relation }: SkillData) =>
  `skill ${kind} ${emphasis} ${relation ?? ""}`;

/** The labels of the node a canvas node shows. */
function Stickers({ categoryId, nodeId }: NodeRefDTO) {
  const { library, service } = useCanvas();
  return (
    <div className="stickers">
      {Object.keys(service.origin(categoryId, nodeId)?.node.labels ?? {}).map((labelId) => {
        const label = library.labels[labelId];
        return label && <Sign key={labelId} label={label} named />;
      })}
    </div>
  );
}

function SkillNodeView({ id, data, isConnectable }: NodeProps<SkillNode>) {
  const { library, service, editable } = useCanvas();
  const [categoryId, nodeId] = parseFlowId(id);
  const node = library.categories[categoryId]?.nodes[nodeId];
  if (!node || "ref" in node) return null;

  return (
    <div className={skillClass("", data)}>
      <Handle type="target" position={Position.Top} isConnectable={isConnectable} />
      {editable ? (
        <EditableText
          editKey={{ kind: "node", id }}
          className="skill-name"
          value={node.name}
          placeholder="Untitled"
          label="Node name"
          onCommit={(name) => service.updateNode(categoryId, nodeId, { name })}
        />
      ) : (
        <span className="skill-name">{node.name || "Untitled"}</span>
      )}
      <Stickers categoryId={categoryId} nodeId={nodeId} />
      <Handle type="source" position={Position.Bottom} isConnectable={isConnectable} />
    </div>
  );
}

/** A reference shows its original, and has no top handle: nothing can be its prerequisite. */
function ReferenceNodeView({ id, data, isConnectable }: NodeProps<ReferenceNode>) {
  const { library, service } = useCanvas();
  const { jump } = useSelection();
  const [categoryId, nodeId] = parseFlowId(id);
  const node = library.categories[categoryId]?.nodes[nodeId];
  if (!node || !("ref" in node)) return null;
  const origin = service.origin(categoryId, nodeId);
  const from = origin && (library.categories[origin.categoryId]?.name || "Untitled");

  return (
    <div className={skillClass("reference", data)}>
      <span className="skill-name">{originName(origin)}</span>
      {origin && (
        <button
          type="button"
          className="reference-from nodrag"
          title={`Go to the original in “${from}”`}
          onClick={() => jump(origin.categoryId, origin.nodeId)}
        >
          <span aria-hidden="true">↗ </span>
          {from}
        </button>
      )}
      <Stickers categoryId={categoryId} nodeId={nodeId} />
      <Handle type="source" position={Position.Bottom} isConnectable={isConnectable} />
    </div>
  );
}

export const nodeTypes = { skill: SkillNodeView, reference: ReferenceNodeView };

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

/** The arrowhead takes its colour from the link, not from the style sheet. */
export const withBlueArrow = (edge: Edge): Edge => ({
  ...edge,
  markerEnd: { type: MarkerType.ArrowClosed, color: "var(--blue)" },
});

/** The items from the store, with the selection of the same items that are shown now. */
function keepSelection<T extends { id: string; selected?: boolean }>(shown: T[], fresh: T[]): T[] {
  const kept = new Set(shown.filter((item) => item.selected).map((item) => item.id));
  return fresh.map((item) => ({ ...item, selected: kept.has(item.id) }));
}

/**
 * The nodes and the links of the categories, each category moved by its offset.
 * `items` must stay the same between renders while the categories do.
 */
export function useGraph(
  items: Pick<BoardCategoryDTO, "categoryId" | "dx" | "dy">[],
): [ItemNode[], Edge[]] {
  const { library, service } = useCanvas();
  const { nextLabel, selected } = useSelection();
  return useMemo(() => {
    // Worked out once for the selection, keyed by flow id, for the nodes and the links.
    const relations = new Map<string, Relation>();
    if (selected !== null) {
      const [categoryId, nodeId] = parseFlowId(selected);
      const { requires, unlocks } = service.neighbours(categoryId, nodeId);
      for (const id of requires) relations.set(flowId(categoryId, id), "requires");
      for (const id of unlocks) relations.set(flowId(categoryId, id), "unlocks");
    }
    const flowNodes: ItemNode[] = [];
    const flowEdges: Edge[] = [];
    for (const { categoryId, dx, dy } of items) {
      const category = library.categories[categoryId];
      if (!category) continue;
      const steps = nextLabel === null ? null : service.nextSteps(categoryId, nextLabel);
      const nextNodes = new Set(steps?.nodes);
      const nextEdges = new Set(steps?.edges);
      for (const [nodeId, node] of Object.entries(category.nodes)) {
        const id = flowId(categoryId, nodeId);
        const marked =
          nextLabel !== null && service.origin(categoryId, nodeId)?.node.labels[nextLabel] === true;
        flowNodes.push({
          id,
          type: "ref" in node ? "reference" : "skill",
          position: { x: node.x + dx, y: node.y + dy },
          data: {
            emphasis: steps === null || marked ? "none" : nextNodes.has(nodeId) ? "next" : "dim",
            relation: relations.get(id) ?? null,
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
  }, [items, library, nextLabel, service, selected]);
}

/**
 * What the canvas shows of the nodes and links from the store.
 * React Flow owns positions and selection; the store wins on every other field.
 */
export function useFlowState<N extends Node>(storeNodes: N[], storeEdges: Edge[]) {
  const { selected, select } = useSelection();
  const [nodes, setNodes, onNodesChange] = useNodesState<N>(storeNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(storeEdges);
  useEffect(() => {
    setNodes((shown) => keepSelection(shown, storeNodes));
  }, [storeNodes, setNodes]);
  useEffect(() => {
    setEdges((shown) => keepSelection(shown, storeEdges));
  }, [storeEdges, setEdges]);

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
    ({ nodes: chosen }: { nodes: N[] }) => {
      select(chosen.length === 1 ? (chosen[0]?.id ?? null) : null);
    },
    [select],
  );

  return {
    nodes,
    edges: edges.map((edge) => (edge.selected ? withBlueArrow(edge) : edge)),
    onNodesChange,
    onEdgesChange,
    onSelectionChange,
  };
}

/**
 * How a canvas zooms to fit its nodes. React Flow copies a changed `fitViewOptions` over the
 * options of a waiting `fitView` call, so the object passed must stay the same between renders.
 */
export const fitViewOptions = Object.freeze({ maxZoom: 1, padding: 0.3 });

/** The items a canvas adds to the menu of a node, after the items every canvas has. */
interface MenuExtras {
  nodeItems?: (at: NodeRefDTO, node: NodeDTO) => MenuItem[];
  referenceItems?: (at: NodeRefDTO) => MenuItem[];
}

/** Gives the menu of a canvas node. The menu is null when the id names no node, and on a canvas that is not editable. */
function useNodeMenu({ nodeItems, referenceItems }: MenuExtras) {
  const { library, service, editable } = useCanvas();
  const { jump } = useSelection();
  const { rename } = useOverlays();

  return (id: string): MenuGroup | null => {
    const [categoryId, nodeId] = parseFlowId(id);
    const node = library.categories[categoryId]?.nodes[nodeId];
    if (!node || !editable) return null;
    const at = { categoryId, nodeId };
    if ("ref" in node) {
      const origin = service.origin(categoryId, nodeId);
      return {
        title: `Reference: ${originName(origin)}`,
        items: [
          ...(origin
            ? [
                {
                  label: "Go to the original",
                  onSelect: () => jump(origin.categoryId, origin.nodeId),
                },
              ]
            : []),
          ...(referenceItems?.(at) ?? []),
        ],
      };
    }
    const items: MenuItem[] = [
      { label: "Rename", onSelect: () => rename({ kind: "node", id }) },
      ...Object.entries(library.labels).map(([labelId, label], index) => ({
        label: label.name,
        checked: node.labels[labelId] === true,
        separated: index === 0,
        onSelect: () => service.setNodeLabel(categoryId, nodeId, labelId, !node.labels[labelId]),
      })),
      ...(nodeItems?.(at, node) ?? []),
    ];
    return { title: `Node: ${node.name || "Untitled"}`, items };
  };
}

interface CanvasFrameProps<N extends Node> extends ReactFlowProps<N, Edge>, MenuExtras {
  ref?: Ref<HTMLElement>;
  /** The nodes shown. The hint appears while there are none. */
  nodes: N[];
  /** Shown while the canvas has no node. */
  hint: string;
  /** The actions that only this canvas has, for the command menu. */
  commands?: () => MenuGroup[];
}

/** What every canvas has: the theme, the grid, the zoom controls, the node menu and the command menu. */
export function CanvasFrame<N extends Node>(props: CanvasFrameProps<N>) {
  const { ref, hint, nodeItems, referenceItems, commands, children, ...flow } = props;
  const { library, service, editable } = useCanvas();
  const { selected } = useSelection();
  const { menu } = useOverlays();
  const nodeMenu = useNodeMenu({ nodeItems, referenceItems });

  const commandGroups = (): MenuGroup[] => {
    const node = selected === null ? null : nodeMenu(selected);
    return [...(commands?.() ?? []), ...(node ? [node] : [])];
  };

  return (
    <main className="canvas" ref={ref}>
      <ReactFlow
        style={themeStyle(service.palette().colours)}
        minZoom={0.1}
        zoomOnDoubleClick={false}
        onNodeContextMenu={(event, node) => {
          if (node.type !== "skill" && node.type !== "reference") return;
          const group = nodeMenu(node.id);
          if (!group) return;
          event.preventDefault();
          if (group.items.length > 0) menu({ x: event.clientX, y: event.clientY }, group.items);
        }}
        {...flow}
      >
        {library.theme.grid && <Background variant={BackgroundVariant.Lines} gap={32} />}
        <Controls showInteractive={false} />
        {children}
        {flow.nodes.length === 0 && (
          <Panel position="top-center" className="coach">
            {hint}
          </Panel>
        )}
      </ReactFlow>
      {editable && <Commands canvas={commandGroups} />}
    </main>
  );
}

/** The command menu while it is open. Only an editable canvas has one. */
function Commands({ canvas }: { canvas: () => MenuGroup[] }) {
  const { commandsOpen } = useView();
  return commandsOpen && <CommandMenu canvas={canvas} />;
}
