export type Id = string;

// Library content. The store snapshot and the export file share these shapes.

export interface LabelDTO {
  name: string;
  /** One emoji or character drawn on a node in place of the label name. */
  sign: string;
  colour: string;
}

/** The place of a node in the library. */
export interface NodeRefDTO {
  categoryId: Id;
  nodeId: Id;
}

/** The outlines a node can take in place of the rectangle. */
export const NODE_SHAPES = ["pill", "diamond", "hexagon"] as const;
export type NodeShape = (typeof NODE_SHAPES)[number];

export interface NodeDTO {
  name: string;
  description: string;
  x: number;
  y: number;
  /** Set of label ids. */
  labels: Record<Id, true>;
  /** A node without a shape is a rectangle. */
  shape?: NodeShape;
}

/**
 * A node that stands for a node of another category, its original. It shows
 * the name and the labels of the original and keeps only its own position.
 */
export interface ReferenceDTO {
  x: number;
  y: number;
  ref: NodeRefDTO;
}

/** `source` is the prerequisite of `target`. */
export interface EdgeDTO {
  source: Id;
  target: Id;
}

/**
 * One canvas of nodes. A tree is a group of linked nodes on it and has no
 * record of its own: a node without links is a tree of one.
 */
export interface CategoryDTO {
  name: string;
  /** Pinned categories appear together on the board. */
  pinned: boolean;
  /** `"ref" in node` tells a reference from a node. */
  nodes: Record<Id, NodeDTO | ReferenceDTO>;
  edges: Record<Id, EdgeDTO>;
}

/** The sizes of a text on the canvas: a heading names a tree, and a note states a requirement. */
export const TEXT_SIZES = ["heading", "note"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/**
 * A text on the canvas of a category. It belongs to no tree and takes no part
 * in prerequisites, labels or the search.
 *
 * The texts of every category stay in one group of the library, and each one
 * names its category. A group inside the category would have to exist before
 * a peer adds its first text, and two peers that create it at once would lose
 * one of the texts.
 */
export interface TextDTO {
  categoryId: Id;
  text: string;
  x: number;
  y: number;
  size: TextSize;
}

/** `device` is the look without a theme: it follows the light or dark setting of the device. */
export const THEME_PRESETS = ["device", "paper", "night", "parchment", "contrast"] as const;
export type ThemePreset = (typeof THEME_PRESETS)[number];

/** The colours of the canvas that a theme sets. */
export const THEME_COLOURS = [
  "background",
  "node",
  "text",
  "link",
  "ink",
  "selected",
  "requires",
  "unlocks",
] as const;
export type ThemeColour = (typeof THEME_COLOURS)[number];

/** A colour of a theme: `#rrggbb`. */
export const HEX_COLOUR = /^#[0-9a-f]{6}$/i;

/**
 * How the canvas of a library looks. A colour given here, as `#rrggbb`,
 * replaces that colour of the pre-made theme. The `device` preset uses none.
 *
 * The colours stay flat beside `preset` and `grid`, one key each. A nested
 * group would have to exist before a peer sets its first colour, and two peers
 * that create it at once would lose one of the colours.
 */
export interface ThemeDTO extends Partial<Record<ThemeColour, string>> {
  preset: ThemePreset;
  /** Whether the canvas draws its grid. */
  grid: boolean;
}

/** The theme of a library that has not set one. */
export const DEFAULT_THEME: Readonly<ThemeDTO> = Object.freeze({ preset: "device", grid: true });

/** A theme that the library keeps under a name: a pre-made theme and the colours that replace its own. */
export interface SavedThemeDTO extends Partial<Record<ThemeColour, string>> {
  name: string;
  preset: ThemePreset;
}

export interface LibraryDTO {
  meta: { name: string };
  theme: ThemeDTO;
  themes: Record<Id, SavedThemeDTO>;
  categories: Record<Id, CategoryDTO>;
  labels: Record<Id, LabelDTO>;
  /** A reader leaves out a text whose category is gone. */
  texts: Record<Id, TextDTO>;
}

export const FILE_VERSION = 1;

export interface LibraryFileDTO {
  version: typeof FILE_VERSION;
  /** An export of one category leaves it out, and so does a file from before themes. */
  theme?: ThemeDTO;
  /** An export of one category leaves them out, and so does a file from before saved themes. */
  themes?: Record<Id, SavedThemeDTO>;
  categories: Record<Id, CategoryDTO>;
  labels: Record<Id, LabelDTO>;
  /** A file from before texts leaves them out. */
  texts?: Record<Id, TextDTO>;
}

// Workspace: the libraries on this device and the open one.

export interface LibraryRefDTO {
  id: Id;
  name: string;
  /** The stored copy of the save service that this device last saved or loaded. */
  revision?: string;
}

/** What a share link carries. `room` and `key` live for one sharing session. */
export interface ShareTicketDTO {
  lib: Id;
  room: string;
  key: string;
}

export interface ShareDTO {
  ticket: ShareTicketDTO;
  peers: number;
}

/** Whether the history of a library holds a step to undo, and a step to redo. */
export interface HistoryDTO {
  undo: boolean;
  redo: boolean;
}

export interface WorkspaceDTO {
  libraries: LibraryRefDTO[];
  currentId: Id;
  library: LibraryDTO;
  share: ShareDTO | null;
  history: HistoryDTO;
}

/** The nodes linked to one node: the ones it requires and the ones it unlocks. */
export interface NeighboursDTO {
  requires: Id[];
  unlocks: Id[];
}

/** How the canvas marks one node or one link. */
export interface HighlightDTO {
  /**
   * Where it stands for the chosen label: a next step, or neither a next step
   * nor a node with the label. Null when no label is chosen, and on a node
   * that carries the label.
   */
  step: "next" | "dim" | null;
  /**
   * On a node: the selected node requires it, or unlocks it. A link of the
   * selected node takes the relation of the node at its other end.
   */
  relation: keyof NeighboursDTO | null;
}

/** The marks of every node and link of one category, by id. */
export interface HighlightsDTO {
  nodes: Record<Id, HighlightDTO>;
  edges: Record<Id, HighlightDTO>;
}

/** The node that holds what a node shows: the node itself, or the original of a reference. */
export interface OriginDTO extends NodeRefDTO {
  node: NodeDTO;
}

/** The place of a match in a text. */
export interface MatchDTO {
  start: number;
  length: number;
}

/** A category whose name matches a search. */
export interface CategoryHitDTO extends MatchDTO {
  categoryId: Id;
}

/** A node that matches a search. */
export interface NodeHitDTO extends MatchDTO {
  categoryId: Id;
  nodeId: Id;
  /** The text that holds the match. */
  field: "name" | "description";
}

export interface SearchResultDTO {
  categories: CategoryHitDTO[];
  /** Matches by name come before matches by description only. */
  nodes: NodeHitDTO[];
}

/** Where a category sits on the board. */
export interface BoardCategoryDTO {
  categoryId: Id;
  /** The top left corner of the category's area: the place of its heading. */
  x: number;
  y: number;
  /** The offset to add to each node position and each text position of the category. */
  dx: number;
  dy: number;
}

/** What the canvas paints with. */
export interface PaletteDTO {
  /** Null when the canvas follows the device. */
  colours: Record<ThemeColour, string> | null;
  /** Each pair of colours that is hard to tell apart where one lies on the other. */
  lowContrast: Array<[ThemeColour, ThemeColour]>;
}

/** The themes of a library that a person can take beside the pre-made ones. */
export interface ThemeChoicesDTO {
  /** The pre-made theme in use with none of its colours replaced. Null when the colours in use differ from every one. */
  preset: ThemePreset | null;
  /** The saved themes in name order. `current` marks the one whose colours are in use. */
  saved: Array<{ id: Id; name: string; current: boolean }>;
  /**
   * `current`: the colours in use match no pre-made and no saved theme.
   * `kept`: the library keeps such colours from before the last change of theme.
   */
  unsaved: "current" | "kept" | null;
}

/** A rectangle on the canvas, in the units of node positions. */
export interface AreaDTO {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Owners. The save service and the app share these shapes.

/** A person who owns saved libraries. The save service holds no other data about them. */
export interface OwnerDTO {
  id: Id;
}

/** One passkey of an owner, as the save service keeps it. */
export interface PasskeyDTO {
  /** The name the browser gives the passkey, in base64url. */
  credentialId: string;
  ownerId: Id;
  /** The COSE public key, in base64url. */
  publicKey: string;
  /** How many times the passkey says it signed. It stays zero on a passkey that does not count. */
  counter: number;
  /** The text the owner tells the passkey by. It can be empty. */
  label: string;
}

/** A passkey as its owner sees it. */
export interface OwnerPasskeyDTO {
  /** The name the browser gives the passkey, in base64url. */
  id: string;
  created: Date;
  /** The text the owner tells the passkey by. It can be empty. */
  label: string;
}

/** What lets an owner log in: the passkeys, and how many recovery codes still work. */
export interface OwnerAccessDTO {
  passkeys: OwnerPasskeyDTO[];
  codes: number;
}

/** What a response from a browser says about itself, before any check. */
export interface PasskeyClaimDTO {
  challenge: string;
  credentialId: string;
}

/** The options that start a passkey prompt in the browser, and the challenge they hold. */
export interface PasskeyPromptDTO {
  options: object;
  challenge: string;
}

/** A login the save service gave out. The token proves it, and the service keeps only its hash. */
export interface LoginDTO {
  owner: OwnerDTO;
  token: string;
  expires: Date;
}

/** The login of a new owner, and the recovery codes in readable form. The service keeps only their hashes. */
export interface NewOwnerDTO extends LoginDTO {
  codes: string[];
}

/** A new owner as the app gets it. The recovery codes show once. */
export interface SignUpDTO {
  owner: OwnerDTO;
  codes: string[];
}

/** Null while no save service answers. The app then offers no login. */
export type LoginStateDTO = { owner: OwnerDTO | null } | null;

// Saved libraries. The save service and the app share these shapes.

/** A library the save service keeps for an owner, without its content. */
export interface SavedLibraryRefDTO {
  id: Id;
  name: string;
  /** Names one stored copy. Every save makes a new one. */
  revision: string;
}

/** A saved library in the list of its owner. */
export interface ListedLibraryDTO extends SavedLibraryRefDTO {
  /** The token of the view link. Null while the link is off. */
  view: string | null;
}

export interface SavedLibraryDTO extends SavedLibraryRefDTO {
  file: LibraryFileDTO;
}

/** A saved library as the save service keeps it. `content` is the export file as JSON text. */
export interface StoredLibraryDTO extends SavedLibraryRefDTO {
  content: string;
}

/** The most that one owner may keep: libraries, and bytes of their content together. */
export interface SaveLimitsDTO {
  libraries: number;
  bytes: number;
}

export type SaveOutcome = "saved" | "stale" | "too-many" | "too-large";

export type PasskeyRemoval = "removed" | "last" | "absent";

/** How a saved library comes to this device: in place of the copy with its id, or as a new library. */
export type LoadMode = "replace" | "copy";

/** A library as a save or a load moves it: the name and the export file. */
export type LibraryCopyDTO = Pick<SavedLibraryDTO, "name" | "file">;

export type ChangeKind = "added" | "changed" | "removed";

interface ChangeBase {
  /** Tells the change from every other change of one review. */
  id: string;
  kind: ChangeKind;
}

/**
 * One difference between two copies of a library. Each kind of change holds
 * the fields that it fills in. A node name is null when the node is missing.
 */
export type ChangeDTO =
  | (ChangeBase & { what: "theme" })
  | (ChangeBase & { what: "name" | "category" | "label"; name: string })
  | (ChangeBase & {
      what: "node" | "reference" | "text";
      /** The name of a node, or what a text says. */
      name: string | null;
      /** The name of the category that holds the item. */
      category: string;
    })
  | (ChangeBase & {
      what: "edge";
      /** The name of the node that the link starts from. */
      name: string | null;
      /** The name of the node that the link leads to. */
      target: string | null;
      /** The name of the category that holds the link. */
      category: string;
    });

/** What a save or a load would replace, for the owner to confirm. */
export interface ReviewDTO {
  /** The stored copy that was compared. Null when the save service holds none. */
  revision: string | null;
  /**
   * The stored copy is not the one that this device last saved, loaded or
   * found equal to its own in a review.
   */
  unseen: boolean;
  /** What the replace changes in the copy that it replaces. */
  changes: ChangeDTO[];
}

// Write shapes

export type UpdateNodeDict = Partial<Pick<NodeDTO, "name" | "description" | "x" | "y">>;
export type UpdateLabelDict = Partial<LabelDTO>;
export type UpdateTextDict = Partial<Omit<TextDTO, "categoryId">>;

// Errors

/** A refusal whose message is written for the person who asked. The interface shows it as it is. */
export class RefusalError extends Error {}

/** The request breaks a rule of the library: a link that closes a loop. */
export class ConflictError extends RefusalError {}

/** The file is not a library export. */
export class InvalidFileError extends RefusalError {}

/** The network address created as many owners as one address may in an hour. */
export class TooManyOwnersError extends RefusalError {}

/** The save service refused a passkey response: it is malformed, late, used before, or from an unknown passkey. */
export class PasskeyError extends RefusalError {}

/** No recovery code that still works matches the text a person sent. */
export class RecoveryCodeError extends RefusalError {}

/** An owner asked to remove the only passkey they have. */
export class LastPasskeyError extends RefusalError {}

/** The request needs a login, and the browser holds none that works. */
export class NotLoggedInError extends RefusalError {}

/** The save service holds a copy of the library that this device did not see. */
export class StaleCopyError extends RefusalError {}

/** The save service holds no saved library with that id. */
export class NotSavedError extends RefusalError {}

/** The library is too large, or the owner keeps as much as one owner may. */
export class SaveLimitError extends RefusalError {}

/** The network address asked for as many view links as one address may in a minute. */
export class TooManyViewsError extends RefusalError {}

// Store protocols

/** A place in the library and the value it takes. A path the library does not have is a type error. */
export type StoreWrite =
  | [path: readonly ["meta", "name"], value: string]
  | [path: readonly ["theme", "preset"], value: ThemePreset]
  | [path: readonly ["theme", "grid"], value: boolean]
  | [path: readonly ["theme", ThemeColour], value: string]
  | [path: readonly ["themes", Id], value: SavedThemeDTO]
  | [path: readonly ["categories", Id], value: CategoryDTO]
  | [path: readonly ["categories", Id, "name"], value: string]
  | [path: readonly ["categories", Id, "pinned"], value: boolean]
  | [path: readonly ["categories", Id, "nodes", Id], value: NodeDTO | ReferenceDTO]
  | [path: readonly ["categories", Id, "nodes", Id, "name" | "description"], value: string]
  | [path: readonly ["categories", Id, "nodes", Id, "x" | "y"], value: number]
  | [path: readonly ["categories", Id, "nodes", Id, "labels", Id], value: true]
  | [path: readonly ["categories", Id, "nodes", Id, "shape"], value: NodeShape]
  | [path: readonly ["categories", Id, "nodes", Id, "ref"], value: NodeRefDTO]
  | [path: readonly ["categories", Id, "edges", Id], value: EdgeDTO]
  | [path: readonly ["labels", Id], value: LabelDTO]
  | [path: readonly ["labels", Id, keyof LabelDTO], value: string]
  | [path: readonly ["texts", Id], value: TextDTO]
  | [path: readonly ["texts", Id, "text"], value: string]
  | [path: readonly ["texts", Id, "x" | "y"], value: number]
  | [path: readonly ["texts", Id, "size"], value: TextSize];

/**
 * A place in the library that holds a whole record, one label of a node, the
 * shape of a node, the original of a reference, or one colour of the theme.
 */
export type StorePath =
  | readonly ["theme", ThemeColour]
  | readonly ["themes", Id]
  | readonly ["categories", Id]
  | readonly ["categories", Id, "nodes", Id]
  | readonly ["categories", Id, "nodes", Id, "labels", Id]
  | readonly ["categories", Id, "nodes", Id, "shape"]
  | readonly ["categories", Id, "nodes", Id, "ref"]
  | readonly ["categories", Id, "edges", Id]
  | readonly ["labels", Id]
  | readonly ["texts", Id];

export interface StoreWriterProtocol {
  /** Sets the value at the path. Does nothing when a parent on the path is gone. */
  put(...write: StoreWrite): void;
  remove(path: StorePath): void;
}

export interface LibraryStoreProtocol {
  /** The same object until the library changes. */
  read(): LibraryDTO;
  /** The listener runs after every change to the content and after every undo and redo. */
  subscribe(listener: () => void): () => void;
  /** Peers receive the writes of one batch together. A batch is one step of the history. */
  batch(write: (writer: StoreWriterProtocol) => void): void;
  /** A batch that is no step of the history, and that leaves the steps to redo in place. */
  batchUnrecorded(write: (writer: StoreWriterProtocol) => void): void;
  history(): HistoryDTO;
  /** Takes back the last step. Leaves the changes of peers in place. Does nothing with no step. */
  undo(): void;
  /** Makes the change of the last undo again. Does nothing with no step. */
  redo(): void;
  /** Ends the sharing session before it, when there is one. */
  share(room: string, key: string, onPeers: (count: number) => void): void;
  stopSharing(): void;
  /** Resolves when the store holds what the device kept of the library. */
  loaded(): Promise<void>;
  /** Ends the sharing session and tells no listener after it. The history stays for the next open, for the last eight libraries that closed. */
  close(): void;
}

export interface LibraryStoresProtocol {
  /** A library that was closed opens with the history it had, and holds what the device kept since. */
  open(id: Id): LibraryStoreProtocol;
  /** Deletes the copy of the library on this device, and its history. */
  destroy(id: Id): Promise<void>;
}

/** The list and the open library are stored apart, so opening a library does not rewrite the list. */
export interface LibraryIndexProtocol {
  /** The stored list, or `null` when nothing readable is stored. An empty list is a list. */
  libraries(): LibraryRefDTO[] | null;
  saveLibraries(libraries: LibraryRefDTO[]): void;
  currentId(): Id | null;
  saveCurrentId(id: Id): void;
  /** Calls `listener` when another tab saves the list of libraries. */
  subscribe(listener: () => void): () => void;
}

/** A file the person chose to import, before it is checked. */
export interface ChosenFileDTO {
  name: string;
  text: string;
}

export interface FilePortProtocol {
  /** Asks the person for a file. Null when the person cancels. */
  choose(): Promise<ChosenFileDTO | null>;
  /** Raises `InvalidFileError`. */
  parse(text: string): LibraryFileDTO;
  download(filename: string, file: LibraryFileDTO): void;
}

/** The example library that comes with the app. */
export interface ExampleLibraryProtocol {
  load(): Promise<LibraryFileDTO>;
}

/** What the save service keeps about owners. Each method takes the time, so the store reads no clock. */
export interface OwnerStoreProtocol {
  /** Forgets the challenges and the logins that ended by `now`, and the creations before `creationsFrom`. */
  prune(now: Date, creationsFrom: Date): Promise<void>;
  /** `ownerId` is the owner the challenge creates. A challenge for a login has none. */
  saveChallenge(challenge: string, ownerId: Id | null, expires: Date): Promise<void>;
  /** Removes the challenge, so that it works once. Null when it is unknown or ended by `now`. */
  takeChallenge(challenge: string, now: Date): Promise<{ ownerId: Id | null } | null>;
  /** How many owners `address` created from `since` on. */
  creationsSince(address: string, since: Date): Promise<number>;
  /**
   * Saves the owner of `passkey` with that one passkey and the recovery codes with these hashes,
   * and counts the creation for `address`. It saves all of them or none.
   */
  createOwner(passkey: PasskeyDTO, address: string, now: Date, codeHashes: string[]): Promise<void>;
  /** Saves one more passkey of an owner that exists. */
  addPasskey(passkey: PasskeyDTO, now: Date): Promise<void>;
  passkey(credentialId: string): Promise<PasskeyDTO | null>;
  /** The passkeys of the owner, the oldest first. */
  passkeys(ownerId: Id): Promise<OwnerPasskeyDTO[]>;
  /**
   * Removes a passkey of the owner unless it is their last one. Gives `last` when it kept the
   * passkey for that reason, and `absent` when the owner has no such passkey.
   */
  deletePasskey(ownerId: Id, credentialId: string): Promise<PasskeyRemoval>;
  /** Changes nothing when the owner has no such passkey. */
  labelPasskey(ownerId: Id, credentialId: string, label: string): Promise<void>;
  /** Puts the recovery codes with these hashes in place of all that the owner had. */
  replaceCodes(ownerId: Id, hashes: string[]): Promise<void>;
  /**
   * Removes the recovery code, so that it works once, saves a login for its owner, and gives the
   * owner. It does both or neither, so a failure leaves the code usable. Null when no code has the hash.
   */
  spendCode(hash: string, tokenHash: string, expires: Date): Promise<Id | null>;
  countCodes(ownerId: Id): Promise<number>;
  saveCounter(credentialId: string, counter: number): Promise<void>;
  saveLogin(tokenHash: string, ownerId: Id, expires: Date): Promise<void>;
  /** Null when the login is unknown or ended by `now`. */
  loginOwner(tokenHash: string, now: Date): Promise<Id | null>;
  deleteLogin(tokenHash: string): Promise<void>;
}

/** What the save service keeps of saved libraries. */
export interface SavedLibraryStoreProtocol {
  /** In name order. */
  list(ownerId: Id): Promise<ListedLibraryDTO[]>;
  /**
   * Stores the copy when the owner stays within `limits` and the store holds
   * none of the library or the copy that `seen` names. The limits count the
   * other libraries of the owner and the bytes of all of them with this copy.
   * Saves of one owner run one after the other. `stale` means the store holds
   * another copy, which stays.
   */
  save(
    ownerId: Id,
    library: StoredLibraryDTO,
    seen: string | null,
    limits: SaveLimitsDTO,
  ): Promise<SaveOutcome>;
  load(ownerId: Id, id: Id): Promise<StoredLibraryDTO | null>;
  delete(ownerId: Id, id: Id): Promise<void>;
  /** Sets the token of the view link, or turns the link off with null. False when the store holds no such library. */
  setView(ownerId: Id, id: Id, token: string | null): Promise<boolean>;
  /** The library whose view link has `token`, whoever owns it. */
  viewed(token: string): Promise<StoredLibraryDTO | null>;
}

/** The passkey checks of the save service. Every method that reads a response raises `PasskeyError` on a bad one. */
export interface PasskeyPortProtocol {
  /**
   * `label` is the name the device of the person shows for the passkey. A
   * device that holds one of the passkeys in `exclude` makes no new one.
   */
  creationPrompt(ownerId: Id, label: string, exclude: string[]): Promise<PasskeyPromptDTO>;
  loginPrompt(): Promise<PasskeyPromptDTO>;
  claim(response: unknown): PasskeyClaimDTO;
  /** The new passkey, once the response answers `challenge` for this site. */
  verifyCreation(
    response: unknown,
    challenge: string,
  ): Promise<Omit<PasskeyDTO, "ownerId" | "label">>;
  /** The new counter of `passkey`, once it signed `challenge` for this site. */
  verifyLogin(response: unknown, challenge: string, passkey: PasskeyDTO): Promise<number>;
}

/** The save service, as the app reaches it. */
export interface OwnerGatewayProtocol {
  /** The logged-in owner, or null. Rejects when no save service answers. */
  current(): Promise<OwnerDTO | null>;
  /**
   * Asks the person for a new passkey and gives it `label`. Null when they
   * cancel. Rejects with `TooManyOwnersError` or `PasskeyError`.
   */
  create(label: string): Promise<SignUpDTO | null>;
  /** Asks the person for a passkey they have. Null when they cancel. Rejects with `PasskeyError`. */
  login(): Promise<OwnerDTO | null>;
  /** Logs in with a recovery code. Rejects with `RecoveryCodeError`. */
  recover(code: string): Promise<OwnerDTO>;
  logout(): Promise<void>;
  /** The passkeys and the recovery codes of the logged-in owner. */
  access(): Promise<OwnerAccessDTO>;
  /**
   * Asks the logged-in owner for one more passkey and gives it `label`. False
   * when they cancel. Rejects with `PasskeyError`.
   */
  addPasskey(label: string): Promise<boolean>;
  labelPasskey(id: string, label: string): Promise<void>;
  /** Rejects with `LastPasskeyError`. */
  removePasskey(id: string): Promise<void>;
  /** Makes a new set of recovery codes for the logged-in owner. The old set stops working. */
  newCodes(): Promise<string[]>;
}

/** The saved libraries of the logged-in owner, as the app reaches them. Every method rejects with `NotLoggedInError`. */
export interface SavedLibrariesGatewayProtocol {
  list(): Promise<ListedLibraryDTO[]>;
  /**
   * The revision of the new stored copy. `seen` is the stored copy this device
   * last saw. Rejects with `StaleCopyError` or `SaveLimitError`.
   */
  save(id: Id, name: string, seen: string | null, file: LibraryFileDTO): Promise<string>;
  /** Null when the service holds no such library. */
  load(id: Id): Promise<SavedLibraryDTO | null>;
  delete(id: Id): Promise<void>;
  /** Turns the view link on and gives its token. Rejects with `NotSavedError`. */
  openView(id: Id): Promise<string>;
  /** Turns the view link off. Rejects with `NotSavedError`. */
  closeView(id: Id): Promise<void>;
  /**
   * The library a view link shows. Needs no login. Null when no link has
   * `token`. Rejects with `TooManyViewsError`.
   */
  view(token: string): Promise<LibraryCopyDTO | null>;
}

// Service protocols

export interface WorkspaceServiceProtocol {
  /** The same object until anything in the workspace changes. */
  state(): WorkspaceDTO;
  subscribe(listener: () => void): () => void;
  createLibrary(name: string): void;
  openLibrary(id: Id): void;
  renameLibrary(name: string): void;
  /** Takes back the last step that this device made in the open library, when there is one. */
  undo(): void;
  /** Makes the change of the last undo again, when there is one. */
  redo(): void;
  /**
   * Deletes a library from this device, and opens another one when it was the
   * open one. Does nothing when the list no longer holds `id`.
   */
  deleteLibrary(id: Id): Promise<void>;
  share(): void;
  stopSharing(): void;
  /** Opens the library a share link names and connects to its peers. */
  join(ticket: ShareTicketDTO): void;
  exportLibrary(): void;
  exportCategory(categoryId: Id): void;
  /**
   * Asks the person for a file and adds its content to the open library.
   * Returns the file name, or null when the person cancels. Raises `InvalidFileError`.
   */
  importFile(): Promise<string | null>;
  /** The libraries the save service keeps for the logged-in owner. Rejects with `NotLoggedInError`. */
  savedLibraries(): Promise<ListedLibraryDTO[]>;
  /**
   * What a save of the open library changes in the stored copy. Null when
   * another library opens before the device gives its copy. Rejects with
   * `NotLoggedInError`.
   */
  reviewSave(): Promise<ReviewDTO | null>;
  /**
   * Saves the open library to the save service, in place of the stored copy
   * `reviewed`, which is null when the review found none. Saves nothing when
   * another library opens before the device gives its copy. Rejects with
   * `StaleCopyError` when the service holds another copy, or when the open
   * library changed after the last review compared it, or with
   * `SaveLimitError` or `NotLoggedInError`.
   */
  saveOnline(reviewed: string | null): Promise<void>;
  /**
   * Opens a library that this device holds, and tells what a load of its
   * saved library changes in it. Null when this device does not hold it, or
   * when another library opens before the device gives its copy. Rejects with
   * `NotSavedError` or `NotLoggedInError`.
   */
  reviewLoad(id: Id): Promise<ReviewDTO | null>;
  /**
   * Opens a saved library. Rejects with `NotSavedError` when the save service
   * no longer holds it, with `StaleCopyError` when it holds another copy than
   * `reviewed`, or when a replace finds the copy on this device changed after
   * the last review compared it, or with `NotLoggedInError`. `reviewed` is
   * null when no review compared a copy, and then a replace needs none.
   */
  loadSaved(id: Id, mode: LoadMode, reviewed: string | null): Promise<void>;
  /** Deletes a library from the save service. The copy on this device stays. Rejects with `NotLoggedInError`. */
  deleteSaved(id: Id): Promise<void>;
  /**
   * Turns the view link of a saved library on and gives its token. A link
   * that is turned on again has a new token. Rejects with `NotSavedError` or
   * `NotLoggedInError`.
   */
  openViewLink(id: Id): Promise<string>;
  /** Turns the view link of a saved library off. Rejects with `NotSavedError` or `NotLoggedInError`. */
  closeViewLink(id: Id): Promise<void>;
  /**
   * The saved library of a view link. Null when no link has `token`. Rejects
   * with `TooManyViewsError`.
   */
  view(token: string): Promise<LibraryCopyDTO | null>;
  /** Opens a new library on this device that holds the content of `copy`. */
  addCopy(copy: LibraryCopyDTO): Promise<void>;
  /** Opens a new library on this device that holds the example library. */
  addExample(): Promise<void>;
}

/** The operations that read a library and change nothing. */
export interface LibraryReaderProtocol {
  /** False when the edge would close a cycle, or when `target` is a reference. */
  canConnect(categoryId: Id, source: Id, target: Id): boolean;
  /**
   * The link to offer for a node held at `at`: the link with its nearest node,
   * from the upper of the two to the lower. Null when that node is too far,
   * the two are linked already, or the link would close a cycle.
   */
  nearLink(categoryId: Id, nodeId: Id, at: { x: number; y: number }): EdgeDTO | null;
  /** Null when the node is gone, or when it is a reference whose original is gone. */
  origin(categoryId: Id, nodeId: Id): OriginDTO | null;
  /**
   * A next step is a node without the label that has at least one prerequisite
   * carrying it, or a link from such a prerequisite. A reference carries the
   * labels of its original. Empty when the category is gone.
   */
  highlights(categoryId: Id, labelId: Id | null, selectedNodeId: Id | null): HighlightsDTO;
  neighbours(categoryId: Id, nodeId: Id): NeighboursDTO;
  /** Ignores case. An empty query matches nothing. */
  search(query: string): SearchResultDTO;
  /** Every pinned category, laid out side by side. */
  board(): BoardCategoryDTO[];
  themeChoices(): ThemeChoicesDTO;
  palette(): PaletteDTO;
}

/** The operations that read a library and the operations that change it. */
export interface LibraryServiceProtocol extends LibraryReaderProtocol {
  addCategory(name: string): Id;
  renameCategory(id: Id, name: string): void;
  setPinned(id: Id, pinned: boolean): void;
  deleteCategory(id: Id): void;

  addNode(categoryId: Id, at: { x: number; y: number }): Id;
  /**
   * Adds a reference to `original`. Raises `ConflictError` unless `original`
   * is a node of another category that is not a reference itself.
   */
  addReference(categoryId: Id, original: NodeRefDTO, at: { x: number; y: number }): Id;
  /**
   * Adds a reference to `original` as a prerequisite of the node `at`: in a
   * free place one row above the node, with a link to it. Raises
   * `ConflictError` as `addReference` does, and when `at` names no node or a
   * reference.
   */
  requireOriginal(at: NodeRefDTO, original: NodeRefDTO): Id;
  /**
   * Turns `duplicate` into a reference to `original`, and keeps its place and
   * the links from it. `original` gains the labels of `duplicate`, and its
   * description when the two differ. A reference to `duplicate` becomes a
   * reference to `original`. In the category of `original` such a reference
   * goes, and `original` takes the links from it. Raises `ConflictError`
   * unless the two are nodes of different categories and neither is a
   * reference, and when `duplicate` has prerequisites.
   */
  mergeNodes(original: NodeRefDTO, duplicate: NodeRefDTO): void;
  /** Raises `ConflictError` when `data` changes the name or the description of a reference. */
  updateNode(categoryId: Id, nodeId: Id, data: UpdateNodeDict): void;
  /** No shape makes the node a rectangle again. Raises `ConflictError` for a reference. */
  setNodeShape(categoryId: Id, nodeId: Id, shape: NodeShape | undefined): void;
  deleteNode(categoryId: Id, nodeId: Id): void;
  /** Raises `ConflictError` when `canConnect` is false. */
  connect(categoryId: Id, source: Id, target: Id): void;
  disconnect(categoryId: Id, edgeId: Id): void;
  /**
   * Moves the nodes of a category into rows: a node sits below everything it
   * requires. The rows fill `area` when the nodes fit in it and run past it
   * when they do not. Each text of the category moves with the node nearest
   * to it.
   */
  arrangeNodes(categoryId: Id, area: AreaDTO): void;

  addLabel(data: LabelDTO): Id;
  updateLabel(id: Id, data: UpdateLabelDict): void;
  deleteLabel(id: Id): void;
  /** Raises `ConflictError` on a reference. */
  setNodeLabel(categoryId: Id, nodeId: Id, labelId: Id, on: boolean): void;

  addText(categoryId: Id, size: TextSize, at: { x: number; y: number }): Id;
  updateText(id: Id, data: UpdateTextDict): void;
  deleteText(id: Id): void;

  /**
   * Takes the colours of a pre-made theme and drops every replaced colour.
   * Unsaved colours in use stay in the library as the one unsaved theme.
   */
  setThemePreset(preset: ThemePreset): void;
  /** Takes the colours of a saved theme. Unsaved colours in use stay in the library as the one unsaved theme. */
  setSavedTheme(id: Id): void;
  /** Takes the colours of the unsaved theme that the library keeps. Does nothing when the colours in use are unsaved. */
  restoreUnsavedTheme(): void;
  /**
   * Saves the colours in use under `name` and drops the unsaved theme. A saved
   * theme of the same name takes the colours. Does nothing when the name is blank.
   */
  saveTheme(name: string): void;
  /** Deletes a saved theme. The colours in use stay. */
  deleteTheme(id: Id): void;
  /**
   * Replaces one colour of the pre-made theme with `value`, a `#rrggbb` colour.
   * `null` takes the colour of the pre-made theme back.
   */
  setThemeColour(colour: ThemeColour, value: string | null): void;
  setGrid(on: boolean): void;
}

/** The owners of the save service. */
export interface OwnerServiceProtocol {
  /** The options for a new passkey. Raises `TooManyOwnersError`. */
  beginCreation(address: string): Promise<object>;
  /**
   * Creates the owner with a set of recovery codes and logs them in. The
   * passkey gets `label`, without the spaces around it and cut to
   * `PASSKEY_LABEL_LETTERS`. Raises `TooManyOwnersError` or `PasskeyError`.
   */
  finishCreation(address: string, response: unknown, label: string): Promise<NewOwnerDTO>;
  /** The options to log in with any passkey of the site. */
  beginLogin(): Promise<object>;
  /** Raises `PasskeyError`. */
  finishLogin(response: unknown): Promise<LoginDTO>;
  /** Logs in the owner of a recovery code. The code works once. Raises `RecoveryCodeError`. */
  loginWithCode(code: string): Promise<LoginDTO>;
  access(ownerId: Id): Promise<OwnerAccessDTO>;
  /** The options for one more passkey of the owner. */
  beginPasskey(ownerId: Id): Promise<object>;
  /** Saves the passkey with `label`, cut as in `finishCreation`. Raises `PasskeyError`. */
  finishPasskey(ownerId: Id, response: unknown, label: string): Promise<void>;
  /** Gives a passkey of the owner another label, cut as in `finishCreation`. */
  labelPasskey(ownerId: Id, credentialId: string, label: string): Promise<void>;
  /** Removes any passkey of the owner but the last. Raises `LastPasskeyError`. */
  removePasskey(ownerId: Id, credentialId: string): Promise<void>;
  /** Makes a new set of recovery codes and cancels the old set. */
  newCodes(ownerId: Id): Promise<string[]>;
  /** The owner a login token proves. Null when the login is unknown or ended. */
  owner(token: string): Promise<OwnerDTO | null>;
  logout(token: string): Promise<void>;
}

/** The saved libraries of the save service. */
export interface SavedLibraryServiceProtocol {
  list(ownerId: Id): Promise<ListedLibraryDTO[]>;
  /**
   * Stores `text`, an export file, in place of the stored copy that `seen`
   * names, and gives the revision of the new copy. Raises `InvalidFileError`,
   * `SaveLimitError`, or `StaleCopyError` when the service holds another copy.
   */
  save(ownerId: Id, id: Id, name: string, seen: string | null, text: string): Promise<string>;
  load(ownerId: Id, id: Id): Promise<SavedLibraryDTO | null>;
  delete(ownerId: Id, id: Id): Promise<void>;
  /**
   * Turns the view link of a saved library on and gives its token. A link
   * that is turned on again has a new token. Raises `NotSavedError`.
   */
  openView(ownerId: Id, id: Id): Promise<string>;
  /** Turns the view link of a saved library off. Raises `NotSavedError`. */
  closeView(ownerId: Id, id: Id): Promise<void>;
  /**
   * The library a view link shows. Null when no link has `token`. Raises
   * `TooManyViewsError` when `address` asked too often.
   */
  view(address: string, token: string): Promise<LibraryCopyDTO | null>;
}

/** The login of the app at the save service. */
export interface LoginServiceProtocol {
  /** The same object until the login changes. */
  state(): LoginStateDTO;
  subscribe(listener: () => void): () => void;
  /**
   * Creates an owner with a new passkey that has `label`, and logs them in.
   * Gives the recovery codes, or null when the person cancels. Rejects with
   * `TooManyOwnersError` or `PasskeyError`.
   */
  create(label: string): Promise<string[] | null>;
  /** Rejects with `PasskeyError`. */
  login(): Promise<void>;
  /** Logs in with a recovery code. Rejects with `RecoveryCodeError`. */
  recover(code: string): Promise<void>;
  logout(): Promise<void>;
  access(): Promise<OwnerAccessDTO>;
  /** False when the person cancels. Rejects with `PasskeyError`. */
  addPasskey(label: string): Promise<boolean>;
  labelPasskey(id: string, label: string): Promise<void>;
  /** Rejects with `LastPasskeyError`. */
  removePasskey(id: string): Promise<void>;
  newCodes(): Promise<string[]>;
}

/** The operations that read and change the theme of a library. */
export type LibraryThemeProtocol = Pick<
  LibraryServiceProtocol,
  | "palette"
  | "themeChoices"
  | "setThemePreset"
  | "setSavedTheme"
  | "restoreUnsavedTheme"
  | "saveTheme"
  | "deleteTheme"
  | "setThemeColour"
  | "setGrid"
>;

/**
 * The operations of a person who looks at a library and may not change its
 * content: they read it, move its nodes and its texts, and change its theme.
 */
export interface LibraryViewerProtocol
  extends
    LibraryReaderProtocol,
    LibraryThemeProtocol,
    Pick<LibraryServiceProtocol, "arrangeNodes"> {
  moveNode(categoryId: Id, nodeId: Id, at: { x: number; y: number }): void;
  moveText(id: Id, at: { x: number; y: number }): void;
}

/**
 * A library whose content takes no change, such as the one of a view link.
 * Its nodes and its texts move and its theme changes in memory, and nothing
 * keeps these changes.
 */
export interface ReadOnlyLibraryProtocol {
  /** The same object until a node or a text moves, or the theme changes. */
  read(): LibraryDTO;
  /** The listener runs after every move and every change of the theme. */
  subscribe(listener: () => void): () => void;
  /** The library as it now stands, with the moves and the theme. */
  copy(): LibraryCopyDTO;
  service: LibraryViewerProtocol;
}

export interface ServicesProtocol {
  workspace: WorkspaceServiceProtocol;
  library: LibraryServiceProtocol;
  login: LoginServiceProtocol;
  /** Shows the content of `copy` in a library that takes no change but a move and a change of the theme. */
  readOnly(copy: LibraryCopyDTO): ReadOnlyLibraryProtocol;
}
