# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog],
and this project adheres to [Semantic Versioning].

## [Unreleased]

## [0.5.0] - 2027-01-02

### If you host the app yourself

- Rebuild your image from the new version. It holds security fixes for Caddy,
  for `ws` and for the signaling server.
- The signaling server and the save service listen on `127.0.0.1`. If your
  proxy runs on another machine, set `HOST` to the address of the interface to
  listen on. `HOST=::` listens on every interface over IPv4 and IPv6, as
  before; `HOST=0.0.0.0` covers IPv4 only. The Docker image needs no change.
- If a proxy stands before the save service or the signaling server, check
  `PROXY_HOPS`, or all users share the limits by network address.
- A static host must answer each path under `/l/` with `index.html`, or named
  view links do not open. The Docker image does.
- After the upgrade, reload each tab that was open during it.

### Added

- An owner can take a public nickname under **Account**. The page of a view
  link shows it as the curator. The app suggests a random nickname.
- An owner whom the person who runs the service allows can give a view link a
  name. The library then also opens at `<site>/l/<nickname>/<name>`, and the
  link with the random address works as before. The deploy guide shows the
  database statement that gives the right.
- A link to the app shows a preview in chats and on social sites: the card
  image, a title and a description. The image comes from the documentation
  site, so a self-hosted app shows it too.
- The command menu lists the actions of a selected text: **Edit text**, the
  change between a heading and a note, and **Delete text**. Click a text to
  select it. A new heading or note starts selected.
- **Log them out** beside **Other browsers**, under **Account**, ends the
  logins of an owner in every other browser.

### Changed

- The signaling server is code of this project, not a changed file of the
  sync library. Its protocol, its limits and its settings stay the same.
  `mise run signaling` builds the server before it starts it.
- The save service sends the token of a view link as `viewToken`, not `view`.
- The save service lets only a login that started in the last ten minutes add
  a passkey, remove a passkey or make new recovery codes. It answers an older
  login with status 403, and the app then asks for the passkey and logs in
  again. A login from before the upgrade counts as an older one.
- New recovery codes and a removed passkey end every other login of the owner.
- A browser that logs in again ends the login that it held.
- The app uses one word for each thing. A saved library is an **online
  copy**, and the library menu shows **Online copies…**. The line between two
  nodes is a **line**, so a link is always an address. The link of the
  **Share** panel is an **invite link**. A passkey has a name, not a label.
  **Copy to this device** replaces **Copy to my libraries**, and
  **Account** replaces **Logged in**. A copy that a
  load or a view link adds is named "(copy)", not "(saved copy)".
- The interface uses five text sizes, three corner radii and one spacing
  scale. Every action button has the same look, and the buttons that remove
  something are red. Small icons replace the text characters in the menus.
- A bar over the canvas names the open category and holds **Add**,
  **Arrange**, **Search and actions**, undo, redo and **Share**. The sidebar
  keeps the library menu, the login and the categories. **Add** lists what the
  right-click menu of the canvas adds, so a touch screen can add a reference,
  a heading and a note. **Arrange** replaces **Arrange to fit**.
- The labels of the library stand on the canvas, at its bottom edge. The
  right bar opens only while a node is selected, and its heading **Labels**
  replaces **Marked as**.
- The library menu has two groups: the libraries, then the actions of the
  open library. Undo and redo left it for the bar over the canvas.
- The menu of a node has one entry for the labels, **Labels…**, and one
  entry for a merge, **Merge with a duplicate…**. The node you start from
  stays the original, and the app asks before it merges.
- The right-click menu of the canvas holds only what it adds. **Arrange** and
  **New category** left it.
- The command menu opens on five actions. It lists every action when you
  type.
- A message after you delete a node, a text or a line has an **Undo**
  button. Messages show at the top of the page.
- The **Share** panel has two tabs, **Edit together** and **View link**.
- The bar over the canvas says whether this device saved or loaded an online
  copy of the open library, **Saved or loaded online** or **On this device**.
  It also holds **Save online**, which left the library menu.
- **Log in** and **Account** stand at the foot of the sidebar. The **Account**
  panel shows each setting as one row with its button, and **Log out** stands
  at the top.
- A panel that grows after it opens stays inside the page.
- On a touch screen each button is at least 44 pixels wide and tall, and the
  dots of a node take a touch around them. On a phone a category opens at a
  zoom that keeps the names of the nodes readable, on the middle of a large
  tree, and the search is one button in the bar. The bar of a phone leaves out
  **On this device** and **Saved or loaded online**.

### Fixed

- Merge duplicates adds only the paragraphs of the description that the
  original does not have. Before, it added the whole description, so a shared
  paragraph could arrive two or three times, and the same merges gave another
  description when two people made them at the same time. A description that an
  earlier merge wrote keeps its repeated paragraphs until you remove them.
- A long chain of references that goes back and forth between two categories
  imports in a moment, and a link into a reference of the chain that becomes a
  node again stays. Before, the import took seconds, and the app removed such a
  link.
- The save service refuses a NUL character in the id or the name of a
  library, in a revision, in a passkey id or in a passkey response, a passkey
  that an owner holds already, a new passkey whose id is longer than 1023
  bytes, and a library id longer than 200 letters. A view link whose token
  holds a NUL character reads as a link that does not exist. A passkey label
  loses its control characters. Before, the service answered some bad requests
  with status 500 and wrote the error to its log.
- Ctrl+Z in the description of a node, or in the name or the sign of a label,
  takes back a burst of typing, not one letter. It adds no step to the
  history, so a later undo on the canvas no longer puts the letters back.
- A merged node no longer shows "Missing node" when its original is gone. It
  becomes a node again, with its own name, description and labels. Two people
  could remove the original with merges at the same time, and one person could
  delete it.
- When two people merge duplicates at the same time, the original keeps the
  description and the labels of every merged node. Before, a merge or an edit
  of the description by one person could replace the text that the merge of
  the other person brought.
- A load of an online copy keeps the name, the description and the labels of
  a merged node on the device. Before, such a node could come back with no
  name.
- A node that was a reference keeps both labels when two offline devices each
  give it its first label. A reference made before this version can still lose
  one of the two labels.
- A chain of thousands of references no longer slows each change of the
  library.
- **Copy link** shows a message when the browser refuses to copy the link.
  Before, nothing changed on the screen.
- A category and the pinned board open with space around a large tree, and
  **Arrange** leaves space around it too. Before, the tree touched the edges
  of the canvas.

### Security

- The save service lets one network address start 30 passkey prompts in a
  minute, to sign up and to log in together. It answers the next one with
  status 429 and stores nothing for it. Before, anyone could make the service
  store a record for each request, with no login and no limit.
- Every limit of the save service and of the signaling server by network
  address counts all the IPv6
  addresses that share their first 64 bits as one address. Before, a client
  with an IPv6 network could send each request from another address and meet
  no limit. People behind one such network share each limit.
- The save service holds the limit of 5 sign-ups in an hour from one network
  address when the sign-ups finish at the same moment. Before, all of them
  passed.
- The Docker image sends security headers with every answer. Another site
  cannot show the app in a frame, the browser stays on HTTPS, and the page
  loads and contacts only its own address and the signaling server of the
  build.
- The Docker image holds Caddy 2.11.9. Caddy 2.10 had high and critical
  security advisories that only a later version fixes.
- A label colour that is not a hex colour of six digits reads as `#495057`,
  and the app page forbids pictures and fonts from other servers. Before, a
  label colour in a file, in a saved library or from a peer could name an
  address on another server, and the browser then asked that server for it.
- The signaling server uses `ws` 8.23.4, which fixes four
  denial-of-service advisories.
- The signaling server closes a connection that sends a message it cannot
  read, a message above 64 KiB, more than 300 messages in a minute, or that
  joins more than 32 rooms at a time. Before, one message that was not JSON
  stopped the server, and so stopped sharing for everyone, and the server set
  no limit on a connection.
- The signaling server lets one network address hold 200 open connections and
  open 400 in a minute, and answers the next one with status 429. Before, it
  set no limit on the number of connections, so one person could open enough of
  them to stop sharing for everyone.
- The signaling server and the save service listen on `127.0.0.1`. Before,
  they listened on every network interface, so other machines on the network
  reached them.
- The development server of the app refuses requests for the local database of
  the save service and for the local tool settings. Before, it gave them to
  any program on the same machine.

## [0.4.0] - 2026-12-31

### Added

- `#demo` in the address of the app adds an example library to the device
  and opens it, with notes on the canvas that explain the app.
- **Technologia** in the sidebar leads to the open library, and leaves the
  page of a view link.
- The page of a view link lets a visitor drag the nodes and the texts, use
  **Arrange to fit** and change the theme, and saves none of it.

### Changed

- **Copy to my libraries** on the page of a view link copies the library as
  the page shows it, with the moves and the theme of the visitor.
- The "Deploy to Coolify" workflow writes `DATABASE_URL` and `APP_ORIGIN` to
  the Coolify application before each deploy, and fails when the
  `DATABASE_URL` secret of the GitHub Environment is missing.

## [0.3.0] - 2026-12-31

### Added

- Text on the canvas: **New heading** and **New note** in the canvas menu put
  a text on a category. A person edits it in place, drags it, changes its
  size and deletes it. A text syncs to everyone who shares the library,
  shows on the pinned board and on the page of a view link, and travels in
  exported files. The list of changes before a save or a load names each
  text that the replace adds, changes or removes. **Arrange to fit** moves
  each text with the node nearest to it. The file format gains the optional
  `texts` field and stays version 1. An earlier version of the app imports a
  file with texts, and drops them without a message.
- **Require a node of another category…** in the menu of a node puts a
  reference above that node, with a link between the two. The search box of
  a reference says what a reference is.
- Node shapes: the right bar gives a node the outline of a pill, a diamond or
  a hexagon in place of the rectangle. The shape syncs with the library,
  shows on the pinned board and on a reference to the node, and travels in
  exported files. The file format gains the optional `shape` field of a node
  and stays version 1. An earlier version of the app imports a file with
  shapes, and drops them without a message.
- Save service: an optional server next to the app, started with
  `mise run service`. A person creates an owner with one passkey and logs in
  again with it through **Log in** in the sidebar. The service keeps no name,
  no email and no password, and lets one network address create five owners
  in an hour. The app shows no login when no service answers at `/api`.
- Recovery codes and more passkeys: the app shows eight recovery codes once
  when a person signs up. A code logs the owner in with no passkey and works
  one time. Under **Logged in** in the sidebar, an owner sees their passkeys,
  adds one, removes any but the last, and makes a new set of codes, which
  cancels the old set. The app asks for a label for each new passkey. The
  label can be empty, and the owner can change it later.
- Saved libraries: a logged-in owner saves the open library to the save
  service with **Save online**, and loads or deletes a saved library under
  **Saved libraries…** in the library menu. A load asks whether to replace the
  copy on the device or to add a new library. Before a save or a load
  replaces a copy, the app lists what the replace adds, changes and removes,
  and replaces nothing when the two copies are the same. The service refuses
  a save over a copy that the owner did not review, a library above 1 MB, and
  more than 100 libraries or 10 MB for one owner.
- View links: an owner turns on a view link for a saved library under
  **Saved libraries…**. The address `#view/<token>` shows the last saved copy
  on a read-only board to anyone, with no login and nothing else of the app.
  **Copy to my libraries** puts a copy on the device of the visitor. The
  owner turns the link off again, and the address then shows that nothing is
  there. The service answers 60 view requests from one network address in a
  minute.
- Undo and redo: Ctrl+Z takes back the last change to the open library, and
  Ctrl+Shift+Z or Ctrl+Y makes it again. The sidebar has **Undo** and
  **Redo**. Undo leaves the changes of peers and the library name in place.
  The app keeps the last 100 steps of each library until the page reloads,
  also while another library is open. It keeps them for the last eight
  libraries that you closed.
- The Docker image holds the save service and starts it when `DATABASE_URL`
  is set.
- The sidebar shows the version, the author, the license, and links to the
  documentation and the source.

### Changed

- The canvas command **New reference…** is named **New reference to another
  category…**.
- The theme colour **Next steps and board headings** is named **Headings,
  notes and next steps**.
- A rectangle node centres its name.

### Fixed

- A tab keeps its libraries when the browser storage is cleared from outside
  the app.
- Merges of duplicates that two peers make before they sync no longer leave a
  reference that shows **Missing node**.
- The name field of a new node takes the focus.

## [0.2.0] - 2026-12-21

### Added

- References: a node can require a node of another category through a
  reference on the canvas. The reference shows the name and the labels of the
  original, leads to it, and counts in the next-steps highlight. The file
  format gains a reference entry in `nodes`, which holds a position and the
  field `ref`. Version 1 files stay valid.
- Merge duplicates: the menu of a node turns a copy of it in another category
  into a reference. The original gains the labels and the description of the
  copy.
- Library themes. **Library menu → Theme…** picks one of four pre-made themes
  for the canvas, replaces single colours and turns the grid on or off. The
  theme syncs to everyone who shares the library and travels in an export of
  the whole library. The file format gains the optional `theme` field and
  stays version 1.
- Saved themes: the theme panel saves the colours in use under a name. Saved
  themes sync with the library and travel in an export of the whole library,
  in the optional `themes` field.
- Command menu: `Ctrl+K`, or **Search and actions** in the sidebar, lists the
  actions and finds categories and nodes by name or description.
- Documentation site at <https://technologia.fancysnake.dev>, built from
  `docs/` with `mise run site:build`.
- Phone layout: the sidebar slides in from a top bar, and the labels and the
  selected node open in a sheet at the bottom.
- "Add a node" button on touch screens.
- Dragging a node next to another node shows a dashed link with an arrowhead
  from the upper node to the lower one. Dropping the node adds that link.
- A selected link is thick and blue.

### Fixed

- Live sharing no longer loses a link that a peer receives before one of its
  nodes. An export leaves out a link that misses a node.
- Two tabs that change the list of libraries, one shortly after the other, both
  keep their change.

## [0.1.0] - 2026-12-04

### Added

- Categories: each category is one canvas, chosen in the sidebar.
- Nodes and prerequisite links. A group of linked nodes is a tree, and a node
  on its own starts one. A link that would close a loop is refused. When two
  people close a loop at the same moment, one of its links is removed. A link
  that has lost one of its nodes is removed too.
- Context menus on the canvas, nodes, links and categories. Double-click adds
  a node or renames a name.
- Labels with a name, a sign and a colour. A node shows the sign of each label
  it carries.
- Next steps: a click on a label highlights every node reachable next from the
  nodes that carry it.
- Right bar for the selected node: description, labels, the nodes it requires
  and the nodes it unlocks.
- Selection colours: the selected node, what it requires and what it unlocks
  each take their own colour, on the nodes and on the links between them.
- "Arrange to fit" on the canvas: puts each node below what it requires,
  inside the part of the canvas in view.
- Pinned board: every pinned category on one read-only canvas.
- Libraries kept in the browser's IndexedDB, with a menu to create, rename,
  switch and delete them. Every open tab shows the same list.
- Sharing over WebRTC through a link. The app asks before it joins a shared
  library. `VITE_SIGNALING_URL` names the signaling server;
  `mise run signaling` starts one.
- Export of a library or one category to a JSON file, and import by id. The
  format is in `docs/file-format.md`.

[Keep a Changelog]: https://keepachangelog.com/en/1.1.0/
[Semantic Versioning]: https://semver.org/spec/v2.0.0.html
[unreleased]: https://github.com/zagrajmy/technologia/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/zagrajmy/technologia/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/zagrajmy/technologia/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/zagrajmy/technologia/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/zagrajmy/technologia/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/zagrajmy/technologia/releases/tag/v0.1.0
