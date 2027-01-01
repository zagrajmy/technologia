import type { Id } from "../../../pacts/common";
import type { LabelDTO, NodeDTO } from "../../../pacts/library";

import { useCanvas, useEditor } from "./canvas";
import { useFieldHistory } from "./history";
import { originName } from "./origin";
import { SHAPE_CHOICES } from "./shape";
import { Sign } from "./Sign";
import { Button } from "./ui/button";
import { useSelectedNode, useView } from "./view";

/** The selected node: its description, its labels, what it requires and what it unlocks. */
export function NodePanel() {
  const { library, service, editable } = useCanvas();
  const { select, jump } = useView();
  const selection = useSelectedNode();
  if (!selection) {
    return <p className="side-hint">Click a node to see its details.</p>;
  }
  const { categoryId, nodeId, node } = selection;

  const { requires, unlocks } = service.neighbours(categoryId, nodeId);
  const labels = Object.entries(library.labels);

  const nodeList = (ids: Id[], relation: "requires" | "unlocks", empty: string) =>
    ids.length === 0 ? (
      <p className="side-hint">{empty}</p>
    ) : (
      <ul className={`node-list ${relation}`}>
        {ids.map((id) => (
          <li key={id}>
            <button type="button" onClick={() => select({ kind: "node", categoryId, nodeId: id })}>
              {originName(service.origin(categoryId, id))}
            </button>
          </li>
        ))}
      </ul>
    );

  if ("ref" in node) {
    const origin = service.origin(categoryId, nodeId);
    const marks = labels.filter(([labelId]) => origin?.node.labels[labelId] === true);
    return (
      <section className="node-panel" aria-label="Selected reference">
        <h2 className="node-title">{originName(origin)}</h2>
        {origin ? (
          <>
            <p className="side-hint">
              A reference to a node in “{library.categories[origin.categoryId]?.name || "Untitled"}
              ”.
            </p>
            <Button variant="outline" onClick={() => jump(origin)}>
              Go to the original
            </Button>
          </>
        ) : (
          <p className="side-hint">The node of this reference is gone.</p>
        )}
        <Marks marks={marks} />
        <h3>Unlocks</h3>
        {nodeList(unlocks, "unlocks", "Nothing yet.")}
      </section>
    );
  }

  return (
    <section className="node-panel" aria-label="Selected node">
      <h2 className="node-title">{node.name || "Untitled"}</h2>
      {editable ? (
        <NodeEditor categoryId={categoryId} nodeId={nodeId} node={node} />
      ) : (
        <NodeReader node={node} />
      )}

      <h3>Requires</h3>
      {nodeList(requires, "requires", "Nothing. This node starts a tree.")}

      <h3>Unlocks</h3>
      {nodeList(unlocks, "unlocks", "Nothing yet.")}
    </section>
  );
}

interface NodeParts {
  categoryId: Id;
  nodeId: Id;
  node: NodeDTO;
}

/** The description, the labels and the shape of a node, to change. */
function NodeEditor({ categoryId, nodeId, node }: NodeParts) {
  const { library, service } = useEditor();
  const labels = Object.entries(library.labels);
  const fieldHistory = useFieldHistory();
  return (
    <>
      <textarea
        {...fieldHistory}
        aria-label="Description"
        placeholder="Add a description"
        rows={4}
        value={node.description}
        onChange={(event) =>
          service.updateNode(categoryId, nodeId, { description: event.target.value })
        }
      />
      <h3>Labels</h3>
      {labels.length === 0 ? (
        <p className="side-hint">No labels yet. Add one with “+ Label” on the canvas.</p>
      ) : (
        <div className="chips">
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
      )}
      <h3>Shape</h3>
      <div className="chips">
        {SHAPE_CHOICES.map(({ shape, label }) => (
          <button
            key={label}
            type="button"
            className="chip"
            aria-pressed={node.shape === shape}
            onClick={() => service.setNodeShape(categoryId, nodeId, shape)}
          >
            {label}
          </button>
        ))}
      </div>
    </>
  );
}

/** The description and the labels of a node, to read. */
function NodeReader({ node }: { node: NodeDTO }) {
  const { library } = useCanvas();
  return (
    <>
      {node.description && <p className="node-description">{node.description}</p>}
      <Marks
        marks={Object.entries(library.labels).filter(([labelId]) => node.labels[labelId] === true)}
      />
    </>
  );
}

/** The labels of a node, to read. Nothing when the node has none. */
function Marks({ marks }: { marks: [Id, LabelDTO][] }) {
  if (marks.length === 0) return null;
  return (
    <>
      <h3>Labels</h3>
      <ul className="legend-list">
        {marks.map(([labelId, label]) => (
          <li key={labelId} className="chip">
            <Sign label={label} />
            {label.name}
          </li>
        ))}
      </ul>
    </>
  );
}
