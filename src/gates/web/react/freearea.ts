import type { FitViewOptions } from "@xyflow/react";

import { useIsMobile } from "./hooks/use-mobile";
import { useSelectedNode } from "./view";

export const NODE_PANEL_WIDTH = 300;

/** The space, in pixels, between what an action puts on the canvas and the edges of the free area. */
const MARGIN = 56;

/** The part of the canvas that the panel of the selected node leaves free now. */
export function useFreeArea() {
  const isMobile = useIsMobile();
  const selection = useSelectedNode();
  const covered = !isMobile && selection ? NODE_PANEL_WIDTH : 0;

  return {
    /** How many pixels the middle of the free area is to the left of the middle of the canvas. */
    shift: covered / 2,
    /** The free area inside its margin, for a canvas that fills `pane`. */
    inside: (pane: DOMRect) =>
      new DOMRect(
        pane.x + MARGIN,
        pane.y + MARGIN,
        pane.width - covered - 2 * MARGIN,
        pane.height - 2 * MARGIN,
      ),
    /** The padding of a fit into the free area, with `side` at each edge that the panel does not cover. */
    padding: (side: `${number}%` | `${number}px` = `${MARGIN}px`): FitViewOptions["padding"] => ({
      x: side,
      y: side,
      right: covered > 0 ? `${covered + MARGIN}px` : side,
    }),
  };
}
