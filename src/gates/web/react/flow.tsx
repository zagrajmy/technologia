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
  type FitViewOptions,
  type Node,
  type NodeProps,
  type ReactFlowProps,
} from "@xyflow/react";
import { ArrowUpRightIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";

import { type Id } from "../../../pacts/common";
import {
  type BoardCategoryDTO,
  type HighlightDTO,
  type NodeDTO,
  type NodeRefDTO,
  type PaletteDTO,
} from "../../../pacts/library";
import { useCanvas } from "./canvas";
import { useScreenCommands, type CommandGroup } from "./CommandMenu";
import { EditableText } from "./EditableText";
import { flowId, itemFlowId, nodeFlowId, textFlowId, type FlowItem } from "./flowid";
import { useFreeArea } from "./freearea";
import { useIsMobile } from "./hooks/use-mobile";
import { originName } from "./origin";
import { itemsOf, useOverlays, type MenuGroup, type MenuItem, type Point } from "./overlays";
import { NodeFrame } from "./shape";
import { Sign } from "./Sign";
import { BarActions } from "./TopBar";
import { useView } from "./view";

type NodeItem = Extract<FlowItem, { kind: "node" }>;
type TextItem = Extract<FlowItem, { kind: "text" }>;
type SkillData = { item: NodeItem; marks: HighlightDTO };
type SkillNode = Node<SkillData, "skill">;
type ReferenceNode = Node<SkillData, "reference">;
type TextNode = Node<{ item: TextItem }, "text">;
/** A node, a reference or a text of a category, as the canvas holds it. Its data says what it names. */
export type ItemNode = SkillNode | ReferenceNode | TextNode;
/** A link of a category, as the canvas holds it. A link that the store does not hold has no data. */
export type LinkEdge = Edge<{ categoryId: Id; edgeId: Id }>;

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

function SkillNodeView({ id, data, isConnectable }: NodeProps<SkillNode>) {
  const { library, service, editable } = useCanvas();
  const { categoryId, nodeId } = data.item;
  const node = library.categories[categoryId]?.nodes[nodeId];
  if (!node || "ref" in node) return null;

  return (
    <NodeFrame shape={node.shape} marks={data.marks}>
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
    </NodeFrame>
  );
}

/** A reference shows its original, and has no top handle: nothing can be its prerequisite. */
function ReferenceNodeView({ data, isConnectable }: NodeProps<ReferenceNode>) {
  const { library, service } = useCanvas();
  const { jump } = useView();
  const { categoryId, nodeId } = data.item;
  const node = library.categories[categoryId]?.nodes[nodeId];
  if (!node || !("ref" in node)) return null;
  const origin = service.origin(categoryId, nodeId);
  const from = origin && (library.categories[origin.categoryId]?.name || "Untitled");
  const shape = origin?.node.shape;

  return (
    <NodeFrame shape={shape} reference marks={data.marks}>
      <span className="skill-name">{originName(origin)}</span>
      {origin && (
        <button
          type="button"
          className="reference-from nodrag"
          title={`Go to the original in “${from}”`}
          onClick={() => jump(origin)}
        >
          <ArrowUpRightIcon aria-hidden="true" className="inline size-3.5" /> {from}
        </button>
      )}
      <Stickers categoryId={categoryId} nodeId={nodeId} />
      <Handle type="source" position={Position.Bottom} isConnectable={isConnectable} />
    </NodeFrame>
  );
}

function TextNodeView({ id, data }: NodeProps<TextNode>) {
  const { textId } = data.item;
  const canvas = useCanvas();
  const text = canvas.library.texts[textId];
  if (!text) return null;
  const className = `canvas-text ${text.size}`;

  return canvas.editable ? (
    <EditableText
      editKey={{ kind: "text", id }}
      className={className}
      value={text.text}
      placeholder="Text"
      label="Text on the canvas"
      onCommit={(value) => canvas.service.updateText(textId, { text: value })}
    />
  ) : (
    <span className={className}>{text.text}</span>
  );
}

export const nodeTypes = { skill: SkillNodeView, reference: ReferenceNodeView, text: TextNodeView };

/** A canvas can hold a node of its own kind, whose data names no item. */
const isItem = (node: Node): node is ItemNode =>
  node.type !== undefined && Object.hasOwn(nodeTypes, node.type);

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
export const withBlueArrow = (edge: LinkEdge): LinkEdge => ({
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
): [ItemNode[], LinkEdge[]] {
  const { library, service } = useCanvas();
  const { nextLabel, selected } = useView();
  // The parts, not the object: the same item selected again must not build the graph again.
  const selectedCategoryId = selected?.categoryId;
  const selectedNodeId = selected?.nodeId ?? null;
  return useMemo(() => {
    const flowNodes: ItemNode[] = [];
    const flowEdges: LinkEdge[] = [];
    for (const { categoryId, dx, dy } of items) {
      const category = library.categories[categoryId];
      if (!category) continue;
      const marks = service.highlights(
        categoryId,
        nextLabel,
        selectedCategoryId === categoryId ? selectedNodeId : null,
      );
      for (const [nodeId, node] of Object.entries(category.nodes)) {
        flowNodes.push({
          id: flowId(categoryId, nodeId),
          type: "ref" in node ? "reference" : "skill",
          position: { x: node.x + dx, y: node.y + dy },
          data: {
            item: { kind: "node", categoryId, nodeId },
            marks: marks.nodes[nodeId] ?? NO_MARKS,
          },
        });
      }
      for (const [edgeId, edge] of Object.entries(category.edges)) {
        const { step, relation } = marks.edges[edgeId] ?? NO_MARKS;
        flowEdges.push({
          id: flowId(categoryId, edgeId),
          source: flowId(categoryId, edge.source),
          target: flowId(categoryId, edge.target),
          data: { categoryId, edgeId },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            ...(relation && { color: `var(--${relation})` }),
          },
          animated: step === "next",
          className: classes(step, relation) || undefined,
        });
      }
    }
    const offsets = new Map(items.map((item) => [item.categoryId, item]));
    for (const [textId, text] of Object.entries(library.texts)) {
      const offset = offsets.get(text.categoryId);
      if (!offset) continue;
      flowNodes.push({
        id: textFlowId(textId),
        type: "text",
        position: { x: text.x + offset.dx, y: text.y + offset.dy },
        data: { item: { kind: "text", categoryId: text.categoryId, textId } },
      });
    }
    return [flowNodes, flowEdges];
  }, [items, library, nextLabel, service, selectedCategoryId, selectedNodeId]);
}

/**
 * What the canvas shows of the nodes and links from the store.
 * React Flow owns positions and selection; the store wins on every other field.
 */
export function useFlowState<N extends Node>(storeNodes: N[], storeEdges: LinkEdge[]) {
  const { selectedItem, select } = useView();
  const selectedId = selectedItem && itemFlowId(selectedItem);
  const [nodes, setNodes, onNodesChange] = useNodesState<N>(storeNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<LinkEdge>(storeEdges);
  useEffect(() => {
    setNodes((shown) => keepSelection(shown, storeNodes));
  }, [storeNodes, setNodes]);
  useEffect(() => {
    setEdges((shown) => keepSelection(shown, storeEdges));
  }, [storeEdges, setEdges]);

  // The side panel and a new item can ask for a selection: this makes it here.
  useEffect(() => {
    if (selectedId === null) return;
    setNodes((shown) =>
      shown.every((node) => (node.selected === true) === (node.id === selectedId))
        ? shown
        : shown.map((node) => ({ ...node, selected: node.id === selectedId })),
    );
  }, [selectedId, setNodes]);
  const onSelectionChange = useCallback(
    ({ nodes: chosen }: { nodes: N[] }) => {
      const [only] = chosen;
      select(only && chosen.length === 1 && isItem(only) ? only.data.item : null);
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

// React Flow reads a plain number as pixels.
const fitViewOptions: FitViewOptions = Object.freeze({ maxZoom: 1, padding: "10%" });

/**
 * On a phone the fit stops at a zoom that keeps the name of a node 12 pixels tall, and shows the middle of a larger tree.
 * The Fit View control has no such limit: it shows the whole tree.
 */
const phoneFitViewOptions: FitViewOptions = Object.freeze({
  ...fitViewOptions,
  minZoom: 0.7,
});

/**
 * How a canvas zooms to fit its nodes. React Flow copies a changed `fitViewOptions` over the
 * options of a waiting `fitView` call, so the first render chooses the object and a rotated phone keeps it.
 */
export function useFitViewOptions() {
  const isMobile = useIsMobile();
  const [options] = useState(() => (isMobile ? phoneFitViewOptions : fitViewOptions));
  return options;
}

/** What a canvas adds to the menu of a node, a reference or a text. */
interface MenuExtras {
  /** Follow the items every canvas has for a node, in one group. */
  nodeItems?: (at: NodeRefDTO, node: NodeDTO) => MenuItem[];
  /** Follow the items every canvas has for a text, in one group. */
  textItems?: (textId: Id) => MenuItem[];
  /** With it, the menu ends with the deletion of the item, in a group of its own. */
  onDeleteItem?: (item: FlowItem) => void;
}

/** The menu of a canvas item: its groups for the right-click menu, and its title for the command menu. */
interface ItemMenu {
  title: string;
  groups: MenuGroup[];
}

/**
 * Gives the menu of a canvas item. The menu is null when the item is gone, and on a canvas that is not editable.
 * With `at`, the menu of a node holds one item for all the labels, which opens them as a menu at that point.
 */
function useItemMenu({ nodeItems, textItems, onDeleteItem }: MenuExtras) {
  const { library, service, editable } = useCanvas();
  const { jump } = useView();
  const { rename, menu } = useOverlays();

  const withDelete = (items: MenuItem[], item: FlowItem, label: string): MenuGroup[] => [
    { items },
    ...(onDeleteItem
      ? [{ items: [{ label, danger: true, onSelect: () => onDeleteItem(item) }] }]
      : []),
  ];

  return (item: FlowItem, at?: Point): ItemMenu | null => {
    if (!editable) return null;
    if (item.kind === "text") {
      const { textId } = item;
      if (!library.texts[textId]) return null;
      return {
        title: "Text",
        groups: withDelete(
          [
            {
              label: "Edit text",
              onSelect: () => rename({ kind: "text", id: textFlowId(textId) }),
            },
            ...(textItems?.(textId) ?? []),
          ],
          item,
          "Delete text",
        ),
      };
    }
    const { categoryId, nodeId } = item;
    const ref = { categoryId, nodeId };
    const node = library.categories[categoryId]?.nodes[nodeId];
    if (!node) return null;
    if ("ref" in node) {
      const origin = service.origin(categoryId, nodeId);
      return {
        title: `Reference: ${originName(origin)}`,
        groups: withDelete(
          origin ? [{ label: "Go to the original", onSelect: () => jump(origin) }] : [],
          item,
          "Delete reference",
        ),
      };
    }
    const labels: MenuItem[] = Object.entries(library.labels).map(([labelId, label]) => ({
      id: labelId,
      label: label.name,
      checked: node.labels[labelId] === true,
      onSelect: () => service.setNodeLabel(categoryId, nodeId, labelId, !node.labels[labelId]),
    }));
    const items: MenuItem[] = [
      { label: "Rename", onSelect: () => rename({ kind: "node", id: nodeFlowId(ref) }) },
      ...(at && labels.length > 0
        ? [{ label: "Labels…", onSelect: () => menu(at, [{ items: labels }]) }]
        : labels),
      ...(nodeItems?.(ref, node) ?? []),
    ];
    return {
      title: `Node: ${node.name || "Untitled"}`,
      groups: withDelete(items, item, "Delete node"),
    };
  };
}

interface CanvasFrameProps<N extends Node>
  extends Omit<ReactFlowProps<N, LinkEdge>, "children">, MenuExtras {
  ref?: Ref<HTMLElement>;
  /** The nodes shown. The hint appears while there are none. */
  nodes: N[];
  /** Shown while the canvas has no node. */
  hint: string;
  /** The actions that only this canvas has, for the command menu. */
  commands?: () => CommandGroup[];
  /** The actions of the canvas, shown in the bar over it. */
  actions?: ReactNode;
}

/** What every canvas has: its actions in the bar over it, the theme, the grid, the zoom controls, the right-click menu of a node, a reference or a text, and the actions of a selected node, reference or text in the command menu. */
export function CanvasFrame<N extends Node>(props: CanvasFrameProps<N>) {
  const { ref, hint, nodeItems, textItems, onDeleteItem, commands, actions, ...flow } = props;
  const { library, service } = useCanvas();
  const { selectedItem } = useView();
  const { menu } = useOverlays();
  const itemMenu = useItemMenu({ nodeItems, textItems, onDeleteItem });
  const { padding } = useFreeArea();

  useScreenCommands((): CommandGroup[] => {
    const found = selectedItem && itemMenu(selectedItem);
    return [
      ...(found ? [{ title: found.title, items: itemsOf(found.groups) }] : []),
      ...(commands?.() ?? []),
    ];
  });

  return (
    <>
      <BarActions>{actions}</BarActions>
      <main className="canvas" ref={ref}>
        <ReactFlow
          style={themeStyle(service.palette().colours)}
          minZoom={0.1}
          zoomOnDoubleClick={false}
          onNodeContextMenu={(event, node) => {
            if (!isItem(node)) return;
            const at = { x: event.clientX, y: event.clientY };
            const found = itemMenu(node.data.item, at);
            if (!found) return;
            event.preventDefault();
            menu(at, found.groups);
          }}
          {...flow}
        >
          {library.theme.grid && <Background variant={BackgroundVariant.Lines} gap={32} />}
          <Controls showInteractive={false} fitViewOptions={{ padding: padding("5%") }} />
          {flow.nodes.length === 0 && (
            <Panel position="top-center" className="coach">
              {hint}
            </Panel>
          )}
        </ReactFlow>
      </main>
    </>
  );
}
