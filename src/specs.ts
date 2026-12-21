/** Space a node takes on the board. The layout reads no rendered sizes. */
export const NODE_WIDTH = 180;
export const NODE_HEIGHT = 70;

/** Horizontal space between two trees on the board. */
export const BOARD_GAP = 200;

/**
 * A dragged node is offered a link to the nearest node when the space between the two is at most this.
 * It stays below `ARRANGE_MIN_GAP_X`, so an arranged node is not in range of its neighbours.
 */
export const LINK_OFFER_GAP = 20;

export const DEFAULT_LIBRARY_NAME = "My library";
export const JOINED_LIBRARY_NAME = "Shared library";

/** Arranged nodes stand one step apart when they fit the view, and keep at least the gap when they do not. */
export const ARRANGE_MIN_GAP_X = 24;
export const ARRANGE_MIN_GAP_Y = 44;
export const ARRANGE_MAX_STEP_X = 260;
export const ARRANGE_MAX_STEP_Y = 170;
/** The arranged layout grows to at most this many times the view. */
export const ARRANGE_MAX_SCALE = 100;
/** How many times the layout reorders the rows, down and up, to make fewer links cross. */
export const ARRANGE_SWEEPS = 4;
// shortcut: a tree with more links keeps its row order, because counting crossings compares every
// pair of links; count them a faster way if large trees need untangling.
export const ARRANGE_MAX_SWEPT_LINKS = 1000;
