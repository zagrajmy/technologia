import type { Id, LibraryServiceProtocol } from "../../../pacts";

import { useCanvas } from "./canvas";
import { below, useOverlays, type Point } from "./overlays";
import { useWorkspace } from "./services";
import { Sign } from "./Sign";
import { useView } from "./view";

const COLOURS = [
  "#e03131",
  "#f08c00",
  "#2f9e44",
  "#1098ad",
  "#1971c2",
  "#7048e8",
  "#c2255c",
  "#495057",
];

/** The labels of the library. A click on one highlights what comes next for it. */
export function Legend() {
  const { library, service, editable } = useCanvas();
  const { nextLabel, setNextLabel } = useView();
  const { popover } = useOverlays();
  const labels = Object.entries(library.labels);
  const shown = nextLabel === null ? undefined : library.labels[nextLabel];
  /** Opens the editor of a label. Null on a page that cannot change the labels. */
  const edit = editable
    ? (at: Point, labelId: Id) => popover(at, <LabelEditor service={service} labelId={labelId} />)
    : null;

  return (
    <section className="legend" aria-label="Labels">
      <h2 className="side-title">Labels</h2>
      <ul className="legend-list">
        {labels.map(([labelId, label]) => (
          <li key={labelId} className="legend-item">
            <button
              type="button"
              className="chip"
              aria-pressed={nextLabel === labelId}
              title="Show what comes next for this label"
              onContextMenu={
                edit
                  ? (event) => {
                      event.preventDefault();
                      edit({ x: event.clientX, y: event.clientY }, labelId);
                    }
                  : undefined
              }
              onClick={() => setNextLabel(nextLabel === labelId ? null : labelId)}
            >
              <Sign label={label} />
              {label.name}
            </button>
            {edit && (
              <button
                type="button"
                className="more"
                aria-label={`Edit label ${label.name}`}
                onClick={(event) => edit(below(event.currentTarget), labelId)}
              >
                ⋯
              </button>
            )}
          </li>
        ))}
        {edit && editable && (
          <li>
            <button
              type="button"
              className="ghost"
              onClick={(event) => {
                const labelId = service.addLabel({
                  name: "New label",
                  sign: "★",
                  colour: COLOURS[labels.length % COLOURS.length] ?? "#495057",
                });
                edit(below(event.currentTarget), labelId);
              }}
            >
              + Label
            </button>
          </li>
        )}
      </ul>
      {shown ? (
        <p className="legend-note">
          Highlighted: what you can reach next from the nodes marked “{shown.name}”.
        </p>
      ) : (
        labels.length > 0 && (
          <p className="legend-note">Click a label to see what comes next for it.</p>
        )
      )}
    </section>
  );
}

/** `service` comes from the page: the editor lives in the overlay layer, outside the page that gives the canvas. */
function LabelEditor({ service, labelId }: { service: LibraryServiceProtocol; labelId: Id }) {
  const { library } = useWorkspace();
  const { close } = useOverlays();
  const label = library.labels[labelId];
  if (!label) return null;

  return (
    <div className="panel label-editor">
      <div className="label-editor-row">
        <input
          className="sign-input"
          aria-label="Sign"
          value={label.sign}
          maxLength={4}
          style={{ background: label.colour }}
          onChange={(event) => service.updateLabel(labelId, { sign: event.target.value })}
        />
        <input
          aria-label="Label name"
          value={label.name}
          onChange={(event) => service.updateLabel(labelId, { name: event.target.value })}
        />
      </div>
      <fieldset className="swatches">
        <legend className="visually-hidden">Colour</legend>
        {COLOURS.map((colour) => (
          <button
            key={colour}
            type="button"
            aria-pressed={label.colour === colour}
            aria-label={colour}
            className="swatch"
            style={{ background: colour }}
            onClick={() => service.updateLabel(labelId, { colour })}
          />
        ))}
      </fieldset>
      <button
        type="button"
        className="danger"
        onClick={() => {
          close();
          service.deleteLabel(labelId);
        }}
      >
        Delete label
      </button>
    </div>
  );
}
