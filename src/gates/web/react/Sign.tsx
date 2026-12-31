import type { LabelDTO } from "../../../pacts/library";

/** The sign of a label on the colour of the label. `named` adds the name for screen readers and hover. */
export function Sign({ label, named = false }: { label: LabelDTO; named?: boolean }) {
  return (
    <span
      className="sign"
      style={{ background: label.colour }}
      title={named ? label.name : undefined}
    >
      <span aria-hidden="true">{label.sign}</span>
      {named && <span className="visually-hidden">{label.name}</span>}
    </span>
  );
}
