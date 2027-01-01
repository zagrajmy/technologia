# Technologia

Technologia is a tech tree manager that runs in the browser. Use it for
spells, skills, technologies, a family tree, or anything else where one thing
leads to the next.

--8<-- "README.md:try-it"

![The example library in Technologia: the list of categories, the Fire spell tree on the canvas and the panel of the Shape Fire node](assets/demo.png)

## What it does

- **Categories.** A category is one canvas. You switch between categories in
  the sidebar.
- **Trees.**
  <!-- --8<-- [start:trees] -->
  A group of linked nodes on a canvas is a tree. A node with no lines is a
  tree of one, so you start a new tree by adding a node.
  <!-- --8<-- [end:trees] -->
- **Links.** Drag from the bottom dot of a prerequisite to the top dot of the
  node it unlocks.
  <!-- --8<-- [start:loops] -->
  The app refuses a line that would close a loop. When two people close a
  loop at the same moment, the app removes one of its lines.
  <!-- --8<-- [end:loops] -->
- **References.** A node can require a node of another category. Right-click
  the node and choose the node it requires. A reference to that node goes
  above it, with a line. The reference shows the name and the labels of the
  original and leads to it.
- **Text on the canvas.** A heading names a tree, and a note states a
  requirement that is not a node. To add one, click **Add** in the bar over the
  canvas, or right-click the canvas.
- **Arrange.** "Arrange" moves the nodes of a category.
  <!-- --8<-- [start:arrange] -->
  The command puts each node below what it requires, and the trees side by
  side, inside the part of the canvas you see. A row that is too long
  continues on the next row. On a phone, the names stay large enough to read,
  so a large tree can run past the edges of the screen.
  <!-- --8<-- [end:arrange] -->
- **Node details.** Click a node. The right bar shows its description, its
  labels, its shape, the nodes it requires and the nodes it unlocks.
- **Labels.**
  <!-- --8<-- [start:labels] -->
  A label has a name, a sign and a colour: "owned by Rahul", a green star. A
  node shows the sign of each label it carries.
  <!-- --8<-- [end:labels] -->
- **Next steps.** Click a label at the bottom edge of the canvas. On a phone,
  the last button in the bar over the canvas opens the labels. The canvas
  highlights every node you can reach next from the nodes that carry the label.
- **Search and actions.** Ctrl+K opens one menu. It finds the actions of the
  canvas, the selected node or text, the open category and the library, and
  the label highlights. It also finds categories and nodes by name or description.
- **Undo and redo.** Ctrl+Z takes back your last change to the open library,
  and Ctrl+Shift+Z makes it again.
- **Pinned board.** Pin the categories you use. The board shows all of them on
  one canvas.
- **Sharing.** "Share" makes an invite link. Everyone who opens it sees the whole
  library and can change it. Each person keeps a copy.
- **Themes.** Pick a pre-made theme for the canvas of a library, replace
  single colours, save them as a named theme and hide the grid. Everyone who shares the library sees it.
- **Libraries.** A library holds categories, labels, the texts on its canvases and its themes. Create, rename,
  switch and delete libraries in the menu at the top of the sidebar.
- **Files.** Export a library or one category to a JSON file. Import adds the
  file's content to the open library. A category, label, text or saved theme in
  the file replaces the one with the same id, so importing an old export
  removes the nodes added since. A theme in the file replaces the theme of the
  library. [The file format](file-format.md) is written so
  that you can paste it into a language model and ask for a whole tree.
- **Example library.** Add `#demo` to the address of the app, as in
  [tech.radekmg.pl#demo](https://tech.radekmg.pl#demo). The app adds an
  example library to your device and opens it: spells of four elements and
  the technology of a space colony, with notes that explain the app. The
  library is yours, and nobody else sees your changes.

<!-- --8<-- [start:menus] -->

Right-click the canvas, a node, a line or a category to see what you can do
with it. Double-click a name to change it.
<!-- --8<-- [end:menus] -->

## Where the data lives

![The parts of Technologia: your browser holds the app and your libraries, exports and imports JSON files, and shares a library with other people by a link. Two optional servers stand next to it: the signaling server, and the save service that keeps a copy for your other device and for a view link.](assets/parts.svg)

--8<-- "docs/sharing.md:data"

## Where to go next

- [Using the app](guide.md): the steps for each task.
- [Getting started](getting-started.md): run the app on your machine.
- [Mission](mission.md): why Technologia exists, what it stands for, and what
  it is not.
