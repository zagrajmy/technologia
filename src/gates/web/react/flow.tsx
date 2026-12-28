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

import {
  NODE_SHAPES,
  type BoardCategoryDTO,
  type HighlightDTO,
  type NodeDTO,
  type NodeRefDTO,
  type NodeShape,
  type PaletteDTO,
} from "../../../pacts";
import { useCanvas } from "./canvas";
import { CommandMenu } from "./CommandMenu";
import { EditableText } from "./EditableText";
import { flowId, parseFlowId } from "./flowid";
import { originName } from "./origin";
import { useOverlays, type MenuGroup, type MenuItem } from "./overlays";
import { Sign } from "./Sign";
import { useView } from "./view";

type SkillData = HighlightDTO & Record<string, unknown>;
type SkillNode = Node<SkillData, "skill">;
type ReferenceNode = Node<SkillData, "reference">;
/** A node or a reference of a category, as the canvas holds it. */
export type ItemNode = SkillNode | ReferenceNode;

const classes = (...parts: (string | null)[]) => parts.filter(Boolean).join(" ");

const NO_MARKS: HighlightDTO = { step: null, relation: null };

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

/** The corners of the shapes that a border radius cannot draw, in hundredths of the node box. */
const OUTLINES: Partial<Record<NodeShape, string>> = {
  diamond: "50,0 100,50 50,100 0,50",
  hexagon: "8,0 92,0 100,50 92,100 8,100 0,50",
};

/** The drawn outline of a node, for a shape that has corners to draw. */
function Outline({ shape }: { shape: NodeShape | undefined }) {
  const points = shape && OUTLINES[shape];
  if (!points) return null;
  return (
    <svg className="skill-outline" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
      <polygon points={points} />
    </svg>
  );
}

const SHAPE_NAMES: Record<NodeShape, string> = {
  pill: "Pill",
  diamond: "Diamond",
  hexagon: "Hexagon",
};

/** The shapes to choose from. Null is the rectangle of a node without a shape. */
export const SHAPE_CHOICES: { shape: NodeShape | null; label: string }[] = [
  { shape: null, label: "Rectangle" },
  ...NODE_SHAPES.map((shape) => ({ shape, label: SHAPE_NAMES[shape] })),
];

function SkillNodeView({ id, data, isConnectable }: NodeProps<SkillNode>) {
  const { library, service, editable } = useCanvas();
  const [categoryId, nodeId] = parseFlowId(id);
  const node = library.categories[categoryId]?.nodes[nodeId];
  if (!node || "ref" in node) return null;

  return (
    <div className={classes("skill", node.shape ?? null, data.step, data.relation)}>
      <Outline shape={node.shape} />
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
  const { jump } = useView();
  const [categoryId, nodeId] = parseFlowId(id);
  const node = library.categories[categoryId]?.nodes[nodeId];
  if (!node || !("ref" in node)) return null;
  const origin = service.origin(categoryId, nodeId);
  const from = origin && (library.categories[origin.categoryId]?.name || "Untitled");
  const shape = origin?.node.shape;

  return (
    <div className={classes("skill", "reference", shape ?? null, data.step, data.relation)}>
      <Outline shape={shape} />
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
  const { nextLabel, selected } = useView();
  return useMemo(() => {
    const [selectedCategory, selectedNode] = selected === null ? [] : parseFlowId(selected);
    const flowNodes: ItemNode[] = [];
    const flowEdges: Edge[] = [];
    for (const { categoryId, dx, dy } of items) {
      const category = library.categories[categoryId];
      if (!category) continue;
      const marks = service.highlights(
        categoryId,
        nextLabel,
        selectedCategory === categoryId ? (selectedNode ?? null) : null,
      );
      for (const [nodeId, node] of Object.entries(category.nodes)) {
        const data = marks.nodes[nodeId] ?? NO_MARKS;
        flowNodes.push({
          id: flowId(categoryId, nodeId),
          type: "ref" in node ? "reference" : "skill",
          position: { x: node.x + dx, y: node.y + dy },
          // The spread makes an object literal: an interface has no index signature, so `data` alone does not fit `SkillData`.
          data: { ...data },
        });
      }
      for (const [edgeId, edge] of Object.entries(category.edges)) {
        const { step, relation } = marks.edges[edgeId] ?? NO_MARKS;
        flowEdges.push({
          id: flowId(categoryId, edgeId),
          source: flowId(categoryId, edge.source),
          target: flowId(categoryId, edge.target),
          markerEnd: {
            type: MarkerType.ArrowClosed,
            ...(relation && { color: `var(--${relation})` }),
          },
          animated: step === "next",
          className: classes(step, relation) || undefined,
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
  const { selected, select } = useView();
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
  const { jump } = useView();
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
      ...SHAPE_CHOICES.map(({ shape, label }, index) => ({
        label: `Shape: ${label}`,
        checked: (node.shape ?? null) === shape,
        separated: index === 0,
        onSelect: () => service.setNodeShape(categoryId, nodeId, shape),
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
  const { library, service } = useCanvas();
  const { selected, commandsOpen } = useView();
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
      {commandsOpen && <CommandMenu canvas={commandGroups} />}
    </main>
  );
}
