# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog],
and this project adheres to [Semantic Versioning].

## [Unreleased]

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
- Documentation site at <https://technologia.fancysnake.dev>, built from
  `docs/` with `mise run site:build`.
- Phone layout: the sidebar slides in from a top bar, and the labels and the
  selected node open in a sheet at the bottom.
- "Add a node" button on touch screens.
- Dragging a node next to another node shows a dashed link with an arrowhead
  from the upper node to the lower one. Dropping the node adds that link.
- A selected link is thick and blue.

### Changed

- The sidebar is built on shadcn components.

### Fixed

- Live sharing no longer loses a link that a peer receives before one of its
  nodes. The app hides a link that misses a node instead of removing it, and
  shows it once the node arrives. An export leaves such a link out.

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
[unreleased]: https://github.com/zagrajmy/technologia/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/zagrajmy/technologia/releases/tag/v0.1.0
