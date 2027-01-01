/** Space a node takes on the board. The layout reads no rendered sizes. */
export const NODE_WIDTH = 180;
export const NODE_HEIGHT = 70;

/** The most space a text takes across the board. The stylesheet wraps a text at this width. */
export const TEXT_WIDTH = 320;

/** Horizontal space between two trees on the board. */
export const BOARD_GAP = 200;

/**
 * A dragged node is offered a link to the nearest node when the space between the two is at most this.
 * It stays below `ARRANGE_MIN_GAP_X`, so an arranged node is not in range of its neighbours.
 */
export const LINK_OFFER_GAP = 20;

export const DEFAULT_LIBRARY_NAME = "My library";
export const JOINED_LIBRARY_NAME = "Shared library";
export const EXAMPLE_LIBRARY_NAME = "Example library";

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

/** The colours of each pre-made theme. The `device` preset has none: the stylesheet holds its two looks. */
export const THEMES = {
  paper: {
    background: "#eef2f6",
    node: "#ffffff",
    text: "#16233b",
    link: "#5b6b83",
    ink: "#16233b",
    selected: "#2b59c3",
    requires: "#7048e8",
    unlocks: "#0c8599",
  },
  night: {
    background: "#0f1b30",
    node: "#172742",
    text: "#e6ecf5",
    link: "#9db0cc",
    ink: "#e6ecf5",
    selected: "#8fb1ff",
    requires: "#b197fc",
    unlocks: "#66d9e8",
  },
  parchment: {
    background: "#2a2118",
    node: "#f0e2c0",
    text: "#2b1d0e",
    link: "#b39b74",
    ink: "#f0e2c0",
    selected: "#e8b23a",
    requires: "#e0664f",
    unlocks: "#7bb36a",
  },
  contrast: {
    background: "#000000",
    node: "#ffffff",
    text: "#000000",
    link: "#ffffff",
    ink: "#ffffff",
    selected: "#ffd400",
    requires: "#ff7ad9",
    unlocks: "#3ddcff",
  },
} as const;

/** The key under which a library keeps its one unsaved theme among the saved themes. Every other key is a UUID. */
export const UNSAVED_THEME_ID = "unsaved";

/** The WCAG ratio below which text is hard to read on its background. */
export const MIN_TEXT_CONTRAST = 4.5;
/** The WCAG ratio below which a line or an outline is hard to see on its background. */
export const MIN_LINE_CONTRAST = 3;

/** How many owners one network address may create in an hour. */
export const OWNER_CREATIONS_PER_HOUR = 5;
/** How many passkey prompts one network address may start in a minute, to sign up and to log in together. */
export const PASSKEY_PROMPTS_PER_MINUTE = 30;
/** How long a person has to answer a passkey prompt. */
export const CHALLENGE_MINUTES = 5;
/** How long a login lasts. */
export const LOGIN_DAYS = 30;
/** How long after its start a login may change the passkeys and the recovery codes of its owner. */
export const FRESH_LOGIN_MINUTES = 10;
/** The start of the name a device shows for a passkey. The day of the passkey prompt follows it. */
export const PASSKEY_LABEL = "Technologia";
/** The most letters of the label that an owner gives a passkey. */
export const PASSKEY_LABEL_LETTERS = 50;

/** The fewest and the most letters of a name that the public sees, such as the nickname of an owner. */
export const PUBLIC_NAME_MIN_LETTERS = 3;
export const PUBLIC_NAME_MAX_LETTERS = 40;
/** The public names that nobody may take, because they read as the voice of the site. */
export const RESERVED_PUBLIC_NAMES: readonly string[] = [
  "admin",
  "api",
  "app",
  "demo",
  "help",
  "join",
  "official",
  "support",
  "technologia",
  "view",
];

/** How many recovery codes an owner gets in one set. */
export const RECOVERY_CODES = 8;
/** The letters of a recovery code. There are 32, so 20 of them hold 100 random bits. No letter looks like another. */
export const RECOVERY_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
export const RECOVERY_CODE_LETTERS = 20;

/** The most bytes the export file of one saved library may take. */
export const SAVED_LIBRARY_BYTES = 1024 * 1024;
/** The most bytes the saved libraries of one owner may take together. */
export const SAVED_BYTES_PER_OWNER = 10 * SAVED_LIBRARY_BYTES;
export const SAVED_LIBRARIES_PER_OWNER = 100;
/** The most letters of the id of a saved library. The index of PostgreSQL holds no value above about 2700 bytes. */
export const SAVED_LIBRARY_ID_LETTERS = 200;

/** How many times one network address may ask for the library of a view link in a minute. */
export const VIEW_LINK_REQUESTS_PER_MINUTE = 60;

// Two browsers that share a library send messages below 1 KB, each in one room, and about 15
// messages a minute together.
/** The most bytes one message to the signaling server may take. */
export const SIGNALING_MESSAGE_BYTES = 64 * 1024;
/** How many rooms one connection to the signaling server may be in at a time. */
export const SIGNALING_ROOMS_PER_CONNECTION = 32;
/** How many messages one connection may send to the signaling server in a minute. */
export const SIGNALING_MESSAGES_PER_MINUTE = 300;
/**
 * How many connections to the signaling server one network address may hold open. A tab holds one,
 * so an office of 30 people with 3 tabs each holds 90 behind one address.
 */
export const SIGNALING_CONNECTIONS_PER_ADDRESS = 200;
/**
 * How many connections one network address may open in a minute. It leaves room for every tab of an
 * address to connect again twice, as after a restart of the server.
 */
export const SIGNALING_NEW_CONNECTIONS_PER_MINUTE = 400;

/** How many steps the history of a library keeps for undo. */
export const HISTORY_STEPS = 100;
/** Changes that follow one another within this many milliseconds are one step of the history. */
export const HISTORY_PAUSE_MS = 500;
