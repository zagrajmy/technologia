import type { Id } from "../../../pacts";

import { flowId, parseFlowId } from "./flowid";
import { originName } from "./origin";
import { useServices, useWorkspace } from "./services";
import { Sign } from "./Sign";
import { useView } from "./view";

/** The selected node: its description, its labels, what it requires and what it unlocks. */
export function NodePanel() {
  const { library: service } = useServices();
  const { library } = useWorkspace();
  const { selected, select, jump } = useView();

  const [categoryId, nodeId] = selected === null ? ["", ""] : parseFlowId(selected);
  const category = library.categories[categoryId];
  const node = category?.nodes[nodeId];
  if (!category || !node) {
    return <p className="side-hint">Click a node to see its details.</p>;
  }

  const { requires, unlocks } = service.neighbours(categoryId, nodeId);
  const labels = Object.entries(library.labels);

  const nodeList = (ids: Id[], relation: "requires" | "unlocks", empty: string) =>
    ids.length === 0 ? (
      <p className="side-hint">{empty}</p>
    ) : (
      <ul className={`node-list ${relation}`}>
        {ids.map((id) => (
          <li key={id}>
            <button type="button" onClick={() => select(flowId(categoryId, id))}>
              {originName(service.origin(categoryId, id))}
            </button>
          </li>
        ))}
      </ul>
    );

  if ("ref" in node) {
    const origin = service.origin(categoryId, nodeId);
    return (
      <section className="node-panel" aria-label="Selected reference">
        <h2 className="node-title">{originName(origin)}</h2>
        {origin ? (
          <>
            <p className="side-hint">
              A reference to a node in “{library.categories[origin.categoryId]?.name || "Untitled"}
              ”. Change the node there.
            </p>
            <button type="button" onClick={() => jump(origin.categoryId, origin.nodeId)}>
              Go to the original
            </button>
          </>
        ) : (
          <p className="side-hint">The node of this reference is gone. Delete the reference.</p>
        )}
        <h3>Unlocks</h3>
        {nodeList(unlocks, "unlocks", "Nothing yet.")}
      </section>
    );
  }

  return (
    <section className="node-panel" aria-label="Selected node">
      <h2 className="node-title">{node.name || "Untitled"}</h2>
      <textarea
        aria-label="Description"
        placeholder="Add a description"
        rows={4}
        value={node.description}
        onChange={(event) =>
          service.updateNode(categoryId, nodeId, { description: event.target.value })
        }
      />

      <h3>Marked as</h3>
      {labels.length === 0 ? (
        <p className="side-hint">No labels yet. Add one above.</p>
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

      <h3>Requires</h3>
      {nodeList(requires, "requires", "Nothing. This node starts a tree.")}

      <h3>Unlocks</h3>
      {nodeList(unlocks, "unlocks", "Nothing yet.")}
    </section>
  );
}
