import type { ReactNode } from "react";

import { NODE_SHAPES, type HighlightDTO, type NodeShape } from "../../../pacts";

/** The corners of the shapes that a border radius cannot draw, in hundredths of the node box. Null: the box draws it. */
const OUTLINES: Record<NodeShape, string | null> = {
  pill: null,
  diamond: "50,0 100,50 50,100 0,50",
  hexagon: "8,0 92,0 100,50 92,100 8,100 0,50",
};

const SHAPE_NAMES: Record<NodeShape, string> = {
  pill: "Pill",
  diamond: "Diamond",
  hexagon: "Hexagon",
};

/** The shapes to choose from. No shape is the rectangle. */
export const SHAPE_CHOICES: { shape: NodeShape | undefined; label: string }[] = [
  { shape: undefined, label: "Rectangle" },
  ...NODE_SHAPES.map((shape) => ({ shape, label: SHAPE_NAMES[shape] })),
];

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

interface NodeFrameProps {
  shape: NodeShape | undefined;
  reference?: boolean;
  marks: HighlightDTO;
  children: ReactNode;
}

/** The outer box that a node and a reference share: its classes and its drawn outline. */
export function NodeFrame({ shape, reference, marks, children }: NodeFrameProps) {
  const classes = [
    "skill",
    reference && "reference",
    shape && "shaped",
    shape,
    marks.step,
    marks.relation,
  ];
  return (
    <div className={classes.filter(Boolean).join(" ")}>
      <Outline shape={shape} />
      {children}
    </div>
  );
}
