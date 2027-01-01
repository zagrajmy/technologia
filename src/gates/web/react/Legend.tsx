import type { ReactNode } from "react";

import { EllipsisIcon } from "lucide-react";

import type { Id } from "../../../pacts/common";

import { DEFAULT_LABEL_COLOUR } from "../../../pacts/library";
import { useCanvas, useEditor } from "./canvas";
import { useFieldHistory } from "./history";
import { below, useOverlays, type Point } from "./overlays";
import { useOpenLibrary } from "./services";
import { Sign } from "./Sign";
import { Button } from "./ui/button";
import { useView } from "./view";

const COLOURS = [
  "#e03131",
  "#f08c00",
  "#2f9e44",
  "#1098ad",
  "#1971c2",
  "#7048e8",
  "#c2255c",
  DEFAULT_LABEL_COLOUR,
];

/** The labels of the library. A click on one highlights what comes next for it. */
export function Legend() {
  const { library, editable } = useCanvas();
  const { nextLabel } = useView();
  const shown = nextLabel === null ? undefined : library.labels[nextLabel];

  return (
    <section className="legend" aria-label="Labels">
      <h2 className="side-title">Labels</h2>
      {editable ? <EditableLabels /> : <LabelList />}
      {shown ? (
        <p className="legend-note">
          Highlighted: what you can reach next from the nodes marked “{shown.name}”.
        </p>
      ) : (
        Object.keys(library.labels).length > 0 && (
          <p className="legend-note">Click a label to see what comes next for it.</p>
        )
      )}
    </section>
  );
}

/** The labels with the buttons that edit them and the button that adds one. */
function EditableLabels() {
  const { library, service } = useEditor();
  const { popover } = useOverlays();
  const edit = (at: Point, labelId: Id) => popover(at, <LabelEditor labelId={labelId} />);

  return (
    <LabelList edit={edit}>
      <li>
        <button
          type="button"
          className="ghost"
          onClick={(event) => {
            const labelId = service.addLabel({
              name: "New label",
              sign: "★",
              colour:
                COLOURS[Object.keys(library.labels).length % COLOURS.length] ??
                DEFAULT_LABEL_COLOUR,
            });
            edit(below(event.currentTarget), labelId);
          }}
        >
          + Label
        </button>
      </li>
    </LabelList>
  );
}

/** One chip for each label. With `edit`, each chip also opens the editor of its label. */
function LabelList({
  edit,
  children,
}: {
  edit?: (at: Point, labelId: Id) => void;
  children?: ReactNode;
}) {
  const { library } = useCanvas();
  const { nextLabel, setNextLabel } = useView();

  return (
    <ul className="legend-list">
      {Object.entries(library.labels).map(([labelId, label]) => (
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
            <Button
              variant="ghost"
              size="icon-sm"
              className="more text-muted-foreground"
              aria-label={`Edit label ${label.name}`}
              onClick={(event) => edit(below(event.currentTarget), labelId)}
            >
              <EllipsisIcon aria-hidden="true" />
            </Button>
          )}
        </li>
      ))}
      {children}
    </ul>
  );
}

function LabelEditor({ labelId }: { labelId: Id }) {
  const { library, service } = useOpenLibrary();
  const { close } = useOverlays();
  const fieldHistory = useFieldHistory();
  const label = library.labels[labelId];
  if (!label) return null;

  return (
    <div className="panel label-editor">
      <div className="label-editor-row">
        <input
          {...fieldHistory}
          className="sign-input"
          aria-label="Sign"
          value={label.sign}
          maxLength={4}
          style={{ background: label.colour }}
          onChange={(event) => service.updateLabel(labelId, { sign: event.target.value })}
        />
        <input
          {...fieldHistory}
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
      <Button
        variant="destructive"
        onClick={() => {
          close();
          service.deleteLabel(labelId);
        }}
      >
        Delete label
      </Button>
    </div>
  );
}
