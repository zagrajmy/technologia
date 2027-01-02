---
description: "Technologia code layout for contributors: the GLIMPSE layers under src/, the import rules oxlint enforces, the data model, the tests and the commit gate."
---

# Architecture

--8<-- "README.md:develop"

The mutation tests take about 40 minutes. After a merge to `main`, CI tests
every mutant and keeps the results. On a pull request, CI takes most results
from `main`. It tests a mutant that is new or whose code changed. It tests a
killed mutant again when every test that killed it changed or is gone, and any
other mutant when a new or changed test covers it. So the job can miss the
effect of a change in other code: in the same file, or in another file, such as
one in `src/pacts`. A failure of this job shows on the pull request and does not
block the merge. Run `mise run mutation` before you ask for a review.

The documentation site is MkDocs Material, built from `docs/`. The build is
strict: a broken link between pages or a broken anchor fails it. The build
does not check web addresses.

[exemplar](https://exemplar.fancysnake.dev) checks the repository's setup
against shared standards. [tingle](https://tingle.fancysnake.dev) counts
suppressed lint rules, type escapes and similar debt.

## Layers

The code follows the [GLIMPSE](https://glimpse.fancysnake.dev/) layers. Each
layer imports only the layers named here. `.oxlintrc.json` holds the rules, so
`mise run fullcheck` fails on an import that breaks one.

| Path                            | Holds                                              | May import                                 |
| ------------------------------- | -------------------------------------------------- | ------------------------------------------ |
| `src/pacts/{noun}.ts`           | DTOs, write shapes, protocols, errors              | Other `pacts` files                        |
| `src/specs.ts`                  | Business constants                                 | Nothing                                    |
| `src/mills/{noun}.ts`           | Services and pure rules                            | `pacts` and `specs`. No Yjs, React or zod. |
| `src/links/{port}/{adapter}.ts` | The [adapters](#adapters)                          | `pacts`. No React.                         |
| `src/gates/web/react/`          | The interface                                      | `pacts`. No Yjs or zod.                    |
| `src/gates/api/hono/`           | The HTTP API of the save service                   | `pacts`. No Yjs or zod.                    |
| `src/gates/api/ws/`             | The WebSocket API of the signaling server          | `pacts`. No Yjs or zod.                    |
| `src/inits.tsx`                 | Builds the services, renders the app and reads env | Every layer                                |
| `src/inits.service.ts`          | Builds and starts the save service and reads env   | Every layer                                |
| `src/inits.signaling.ts`        | Builds and starts the signaling server, reads env  | Every layer                                |
| `src/edges/`                    | Nothing yet                                        |                                            |

The interface reaches the services through `useServices()` and reads state
through `useWorkspace()` and `useLogin()`. It reads the library that a page
shows through `useCanvas()`: the open library, or the library of a view link.
`useCanvas()` gives the write operations only on a page that may change its
library. Any other page gets the operations that move a node or a text and
that change the theme. A part that changes the library takes them from `useEditor()`, which
raises on any other page. `useServices()` does not give the service of the open
library.

The repository holds three programs that share `pacts`, `specs` and the layer
rules. The two APIs share `src/gates/api/address.ts`, which reads the network
address of a client. `src/inits.tsx` starts the app in the browser. `src/inits.service.ts`
starts the save service on Node, and Vite builds it into `dist-service/`.
`src/inits.signaling.ts` starts the signaling server on Node, and Vite builds
it into `dist-signaling/`.

## Model

The code keeps its own names for some things. A message or a guide uses the
word of the interface. There, a link is always an address.

| The interface says | The code says                     |
| ------------------ | --------------------------------- |
| line               | edge, or link                     |
| online copy        | saved library (`SavedLibraryDTO`) |
| invite link        | share link (`buildShareLink`)     |
| passkey name       | passkey label (`labelPasskey`)    |

- A library holds categories, labels, texts, one theme and the saved themes. A category is one canvas of nodes
  and edges.
- A tree has no record. It is a group of linked nodes.
- A reference names a node of another category, its original. It sits among
  the nodes, and its only content is a position and the original. It has links
  of its own. The name and the labels come from the original when they are read.
  The app also writes an empty list of labels with each new reference: if two
  devices each made a missing list later, one list would stay and the label in
  the other would be lost.
  A node that a merge turns into a reference keeps its name, its description
  and its labels in the store, under the reference, with a record of what the
  original has from it. A merge writes the labels to the original and no
  description: the description is one value, and the merge of another person at
  the same time would replace it. Readers add to the original each paragraph of
  a merged node that it lacks. No file holds what a merged node keeps. A load
  of a saved copy and an import of a file leave it in place on the device, and
  a library loaded on a new device has none. Such a write marks all that the node holds as copied,
  so readers add none of it to the original. When two people merge at the same
  time, a reference can name another reference, and a merge can miss content.
  The app writes no repair for this, so undo can still take a merge back.
  Instead, readers take the node at the end as the original and see on it each
  missed paragraph and label. A node merged straight into the original comes
  first, then the earlier merge, and the place of the merged node settles a tie,
  so every device shows one order. An edit of its description records, for each
  merged node, the paragraphs of that node that the new description lacks, and
  an edit of its labels stores the labels only. The
  removal of a category, or of a reference that a person added, stores on the
  original what it shows, and records the
  missing paragraphs in the same way. Readers add no recorded paragraph, so a paragraph
  or label that a person removes stays removed. A paragraph with no record
  shows again when the edit of another person replaces the description. Such a removal
  writes the description, so the edit that another person makes
  to it at the same time can be lost. A merge removes no merged node. A merged
  node can stand in the category of the new original, which it cannot name. The
  merge then hides it: the node stays in the store with a mark, every reader
  leaves it out, and the original shows its content. Another person can keep
  text under that node at the same time, and a removal would take the text with
  it. A person who removes a merged node hides it too, with a second mark that
  names the original that the node had then, and the removal writes nothing to
  that original. A deletion can remove the original of a merged node. The
  merged node then becomes a node again and shows its own content, also when it
  was hidden. A merged node that a person removed goes with the original that
  the mark names, when the device that deletes that original holds the removal.
  A later merge of that original into another node takes the removed node with
  it. When that other node goes and the named original stays, the removed node
  stays removed and names that original again. A reference that a person added
  holds no content and shows "Missing node".
- A text is a heading or a note on the canvas of a category. The library
  holds the texts of every category in one group, and each text names its
  category. A text whose category is gone stays in the store, and every
  reader leaves it out.
- The store snapshot (`LibraryDTO`) and the export file (`LibraryFileDTO`)
  share the categories, the labels, the texts, the theme and the saved themes, so [the file format](file-format.md) also describes that part of
  the stored data. The snapshot also holds the library name and what merged nodes
  keep. The file holds a version number instead. Its theme, its saved themes and its texts are optional.
- Every change to the content of a library goes through a service in `mills`,
  then through `LibraryStoreProtocol.batch` or `batchUnrecorded`. A repair that
  the app makes by itself and the content that arrives with a new library use
  `batchUnrecorded`, so the history does not hold them. The list of libraries
  and the deletion of a library use neither.
- The store of a library keeps a history of the batches that this
  device wrote, up to 100 steps. Batches less than half a second apart are one
  step. Undo takes back one step and leaves the changes of peers in place. The
  history holds no write to the library name, no repair that the app makes by
  itself, and no content that arrives with a new library. A store that closes
  stays in memory with its history, without its sharing session, for the last
  eight libraries that closed, and the next
  open of the library gives that store again. The store then reads the device
  copy again, and the history takes what another tab wrote there as the
  changes of a peer. The history ends when the page reloads, and when the
  library is deleted, in this tab or in another one.
- An owner is a person who owns saved libraries. The save service keeps an id
  and the time of creation for each owner, and the nickname of an owner who
  took one. For each passkey it keeps the
  credential id, the public key, the signature counter, the time of creation
  and the label. The owner writes the label and can leave it empty.
  It keeps the hashes of the recovery codes. For the sign-up limit it
  also keeps the network address and the time of each sign-up. Of an IPv6
  address it keeps the first 64 bits, which name the network of the client, and
  every limit by network address counts such a network as one address. It removes those
  records an hour later, when the next sign-up or login prompt starts. It keeps no other
  data about a person.
- A nickname is public: the page of a view link shows it as the curator. It
  logs nobody in. No two owners have the same nickname, and a nickname that an
  owner leaves is free for another owner at once. One rule checks every name
  that the public sees: 3 to 40 characters of `a` to `z`, digits and hyphens,
  with no hyphen at either end, and not a reserved name.
- A saved library is a copy of a library that the save service keeps for one
  owner, as an export file with the library name. The owner and the library
  id name it together, so two owners can save the library of one share link.
  Each save gives the copy a new revision. Before a save or a load replaces
  a copy, the app lists what differs between the two copies. A save names
  the revision that the list compared, and the service refuses a save when it
  holds another one. The list of libraries on a device keeps the revision
  that the device last saved, loaded or found equal to its own copy, so the
  list of a save can tell that another device made the stored copy.
- A view link shows a saved library to anyone, with no login. The owner turns
  it on and off. The service keeps a random token for a link that is on, and
  the address `#view/<token>` names it. The page of the link holds the
  library itself, in a store in memory, and the open
  library stays as it was. That store takes a new place for a node or a text
  and a change of the theme, and raises on every other change. Nothing keeps
  these changes, and they end with the page. The interface reads the library from the page
  through `useCanvas()`, and shows no other control that changes it. The page gets
  only the read operations, the moves and the theme operations, so any other
  write from it does not compile. **Copy to this device** copies the library
  as the page shows it. The service
  counts the view requests of each network address in memory, for one minute.
- A view link that is on can have a name. The path `/l/<nickname>/<name>`
  then names the link too, and the token works as before. The name follows
  the rule of a public name. No two links of one owner have the same name,
  and two owners can use one name. Only an owner with a nickname and the
  right to name view links sets a name. The service keeps the right as a
  flag on the owner, and only a person with access to the database changes
  it. A link that goes off loses its name. The address follows the nickname:
  when the owner changes it, the old address names no link, and the owner
  who takes the old nickname can name a link of their own there. When the
  owner removes the nickname, all their links lose their names, so a later
  nickname opens no library by an old name.
- An owner has one or more passkeys and a set of eight recovery codes. A code
  logs its owner in once, with no passkey. No login name exists, so a code is
  100 random bits and finds its owner by its hash, which is all that the
  service keeps of it. A new set replaces the old one. The service removes any
  passkey of an owner but the last.
- The save service gives a challenge for each passkey prompt. A challenge
  works once and for five minutes. The service counts the prompts that each
  network address starts to sign up or to log in, in memory, for one minute.
  A login lasts 30 days and travels in a cookie. The service keeps only the
  hash of the login token, with the time the login started and the time it
  ends.
- A login is fresh for ten minutes after it starts, by passkey or by recovery
  code. Only a fresh login starts a new passkey, removes a passkey or makes new
  recovery codes. The service refuses the change from an older login, so a
  person who holds only a copy of the cookie cannot take the account. The app
  then shows the passkey prompt, logs in again and makes the change. A browser
  that logs in again ends the login that it held.
- An owner can end every login but the one of the browser that asks. New
  recovery codes and a removed passkey do the same by themselves.
- The signaling server speaks the protocol of the `y-webrtc` library. A
  browser joins rooms, and the server passes each message for a room to the
  browsers in it. The server keeps a room in memory, and only while a browser
  is in it. It closes a connection that sends a message above 64 KiB, is in
  more than 32 rooms at a time, sends more than 300 messages in a minute, or
  sends a message that it cannot read. One network address holds at most 200
  open connections and opens at most 400 in a minute. The server answers the
  next one with status 429, before the WebSocket opens.

## Adapters

| Path                                  | Does                                                   |
| ------------------------------------- | ------------------------------------------------------ |
| `src/links/library/yjs.ts`            | Keeps a library in IndexedDB and syncs it over WebRTC  |
| `src/links/index/localstorage.ts`     | Keeps the list of libraries and the open one           |
| `src/links/file/zod.ts`               | Checks an imported file                                |
| `src/links/file/browser.ts`           | Asks for a file, checks it, writes an export           |
| `src/links/example/bundled.ts`        | Gives the example library that comes with the app      |
| `src/links/service/http.ts`           | Sends requests to the save service                     |
| `src/links/login/http.ts`             | Asks the save service and shows the passkey prompts    |
| `src/links/online/http.ts`            | Asks the save service for the saved libraries          |
| `src/links/sql/postgres.ts`           | Names the part of a PostgreSQL client that stores use  |
| `src/links/owners/postgres.ts`        | Keeps owners, passkeys, codes and logins in PostgreSQL |
| `src/links/saved/postgres.ts`         | Keeps the saved libraries in PostgreSQL                |
| `src/links/passkey/simplewebauthn.ts` | Makes passkey prompts and checks the responses         |

## Tests

| Path                       | Covers                                               |
| -------------------------- | ---------------------------------------------------- |
| `tests/unit/`              | The services with mocked protocols, and pure helpers |
| `tests/integration/links/` | The adapters against real Yjs and a fake IndexedDB   |
| `tests/integration/mills/` | The services on real Yjs stores, two devices at once |
| `tests/integration/gates/` | The HTTP API of the save service                     |

The adapters of the save service run against PGlite, which is PostgreSQL in
the test process, and against a passkey made in software. The test of
`src/links/login/http.ts` sends its requests through the whole save service.

The React components have no automated tests. Unit tests cover three helpers of
the interface: the canvas ids, the share links and the nickname suggestion. One
integration test imports the example on the [file format](file-format.md) page, so the page and the import
stay in step. `tests/integration/signaling.test.ts` runs the signaling server
in the test process, on a clock that the test moves. It checks that the server
keeps its limits for one connection and for one network address, and that it
logs its own faults and no refusal. Three of its tests build the server and run
it as a separate process. They check that it listens on `127.0.0.1` when `HOST`
is not set, that it reads `PROXY_HOPS`, and that it keeps the message size limit.
`tests/integration/card.test.ts` keeps the preview metadata of the app page and
the docs site in step with the card drawing and `mkdocs.yml`.
