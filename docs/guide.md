---
description: "Use Technologia step by step: add categories and nodes, link prerequisites, arrange trees, mark nodes with labels, see next steps and pin a board."
---

# Using the app

The window has three parts. The sidebar on the left holds the library menu,
the pinned board and the categories. The canvas in the middle shows one
category. The right bar holds the labels and the details of the selected node.

--8<-- "README.md:menus"
Press Enter to keep the new name, or Escape to keep the old one.

## Categories

A category is one canvas. Click a category in the sidebar to open it.

- To add a category, right-click the canvas and choose **New category**.
- To rename a category, double-click its name in the sidebar.
- To delete a category, open its menu and choose **Delete**. Its nodes go
  with it, for everyone who shares the library.

## Nodes

- To add a node, double-click an empty place on the canvas. You can also
  right-click the canvas and choose **Add a node here**.
- To move a node, drag it.
- To rename a node, double-click its name.
- To delete a node, right-click it and choose **Delete node**. You can also
  select it and press Delete or Backspace.

--8<-- "README.md:trees"

## Links

A link says that one node is a prerequisite of another.

- To add a link, drag from the bottom dot of the prerequisite to the top dot
  of the node it unlocks.
- You can also drag a node next to another node. A dashed line shows the link
  the app offers: the upper node becomes the prerequisite. Drop the node to
  add the link, or move it away to add none.
- To remove a link, right-click it and choose **Remove this link**. You can
  also select it and press Delete or Backspace.

A node may have several prerequisites and may unlock several nodes.
--8<-- "README.md:loops"
The app hides a link while one of its nodes is missing. When you share a
library, a link can arrive before its node. The link shows once the node arrives.

## Arrange

**Arrange to fit** moves the nodes of the open category. It appears in the
top left corner of the canvas when the category has two or more nodes. The
canvas menu has the same command: **Arrange nodes to fit the view**.

--8<-- "README.md:arrange"

## The selected node

Click a node to select it. The canvas gives one colour to the selected node,
a second colour to the nodes it requires and a third colour to the nodes it
unlocks. The links between them take the same colours.

The right bar shows the details of the selected node:

- **Description.** Type a description of the node.
- **Marked as.** Set or clear each label of the library on this node.
- **Requires.** The prerequisites of the node.
- **Unlocks.** The nodes that this node unlocks.

## Labels

--8<-- "README.md:labels"
Labels belong to the library, so every category uses the same labels.

- To add a label, click **+ Label** in the right bar. Then type its sign and
  its name, and choose a colour.
- To change a label, click **⋯** beside it, or right-click it.
- To delete a label, open it in the same way and click **Delete label**.
- To put a label on a node, right-click the node and choose the label. You
  can also use **Marked as** in the right bar.

## Next steps

Click a label in the right bar. The canvas highlights each node that does not
carry the label and that a node with the label unlocks. With a label named
"owned", the highlighted nodes are the ones you can get next.

Click the label again to remove the highlight.

## Pinned board

The pinned board shows every pinned category on one canvas, side by side.

- To pin a category, open its menu in the sidebar and choose **Pinned to the
  board**. Choose it again to remove the category from the board.
- To open the board, click **Pinned board** in the sidebar.

On the board you can rename a node and set its labels. To add, move, link or
delete nodes, open the category.

## Theme

The theme sets the colours and the grid of the canvas. It belongs to the
library: every category and the pinned board use it, and everyone who shares
the library sees it. The sidebar, the right bar and the menus keep the colours
of your device.

Open the library menu and choose **Theme…**.

- To pick a pre-made theme, click its name. **Device** is the look of a new
  library: light or dark, as each device is set. **Paper**, **Night**,
  **Parchment** and **High contrast** look the same on every device.
- To replace one colour, pick a theme other than **Device**, then click the
  colour. Click **Reset** beside a colour to take the colour of the theme
  back.
- To save the colours you changed, type a name and click **Save theme**. The
  saved theme shows beside the pre-made themes. To change a saved theme, pick
  it, change its colours and save them under the same name.
- To delete a saved theme, pick it and click **Delete theme**. The canvas
  keeps its colours.

Colours that you changed and did not save show as **Unsaved**. When you pick
another theme, the library keeps them: click **Unsaved** to take them back.
The library keeps one unsaved theme. A later one replaces it.

Saved themes belong to the library, as the theme does. Another library does
not show them.

- To hide or show the grid, clear or set **Grid on the canvas**.

The panel warns you when two colours are hard to tell apart, for example the
node text on the node fill. The colours still apply.

The yellow of the next steps and the colours of the labels stay the same in
every theme.

## Libraries

A library holds categories and labels. The browser keeps each library on your
device, and every open tab shows the same list of libraries. The library menu
is at the top of the sidebar.

- To open another library, choose its name in the menu.
- To add a library, choose **New library**.
- To rename the open library, choose **Rename**.
- To delete the open library, choose **Delete from this device**. People you
  shared it with keep their copies.

The same menu exports and imports files. Read
[Sharing and files](sharing.md) for those commands.
