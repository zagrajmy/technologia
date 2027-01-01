---
description: "Use Technologia step by step: add categories and nodes, link prerequisites, arrange trees, mark nodes with labels, see next steps and pin a board."
---

# Using the app

The window has four parts. The sidebar on the left holds the library menu,
the pinned board and the categories. The canvas in the middle shows one
category. The bar over the canvas names the category and holds **Add**,
**Arrange**, the search, undo, redo and **Share**. On a site with a save
service, the bar also says whether this device saved or loaded an online copy,
and once you are logged in it holds **Save online**. The labels of the
library stand at the bottom edge of the canvas. The right bar opens when you
select a node and shows its details.

On a phone, the last button in the bar over the canvas opens the labels and the
details of the selected node. The button reads **Labels**, or the name of the
selected node.

--8<-- "docs/index.md:menus"
Press Enter to keep the new name, or Escape to keep the old one.

## Categories

A category is one canvas. Click a category in the sidebar to open it.

- To add a category, click **New category** at the bottom of the sidebar.
- To rename a category, double-click its name in the sidebar.
- To delete a category, open its menu and choose **Delete**. Its nodes go
  with it, for everyone who shares the library.

## Nodes

- To add a node, double-click an empty place on the canvas. You can also
  click **Add** in the bar over the canvas, or right-click the canvas, and
  choose **New node**.
- To move a node, drag it.
- To rename a node, double-click its name.
- To delete a node, right-click it and choose **Delete node**. You can also
  select it and press Delete or Backspace.

--8<-- "docs/index.md:trees"

## Lines

A line says that one node is a prerequisite of another.

- To add a line, drag from the bottom dot of the prerequisite to the top dot
  of the node it unlocks.
- You can also drag a node next to another node. The app offers a line and
  shows it dashed: the upper node becomes the prerequisite. Drop the node to
  add the line, or move it away to add none.
- To remove a line, right-click it and choose **Remove this line**. You can
  also select it and press Delete or Backspace.

A node may have several prerequisites and may unlock several nodes.
--8<-- "docs/index.md:loops"
The app hides a line while one of its nodes is missing. When you share a
library, a line can arrive before its node. The line shows once the node
arrives.

## References

A reference stands for a node of another category. Use it when a node
requires a node of another category: a spell in "Magic" that needs a skill
from "Combat".

- To add a reference, right-click the node that requires it and choose
  **Require a node of another category…**. Then type the name of the node
  of the other category and choose it. The reference goes above the node
  that requires it, with a line between the two.
- To add a reference without a line, right-click the canvas and choose **New
  reference to another category…**.
- To make such a reference a prerequisite, drag from its bottom dot to the
  top dot of the node that requires it. A reference has no top dot: add the
  prerequisites of a node to the original.
- To open the original, click the category name on the reference.
- To delete a reference, right-click it and choose **Delete reference**. The
  original stays.

### Merge duplicates

When two categories each hold a copy of the same node, merge the copies. One
copy stays the original. The other copy becomes a reference to it and keeps
its place and the lines from it.

1. Right-click the copy that stays and choose **Merge with a duplicate…**.
2. Choose the other copy.
3. Read the question, which says what the merge changes, and click **Merge**.

The search starts with the name of the node, and shows the nodes of the other
categories. The original keeps its name. It gains the labels of the other
copy, and each paragraph of its description that the original does not have.
Each reference to the other copy now leads to the original. A reference to
the other copy in the category of the original goes away, and the original
takes the lines from it. A line that would close a loop is dropped.

The app refuses the merge when the copy that becomes a reference has
prerequisites. Remove those lines first, or keep that copy as the original.

A reference has a dashed border. It shows the name, the labels and the shape
of the original, and you change them only on the original. The next-steps highlight
counts a reference as a node that carries the labels of its original.

When the original or its category is deleted, the reference shows "Missing
node". The same happens when you import a category without the category of
the original. Delete such a reference, or bring the original back.

## Text on the canvas

Put a heading above a tree to name it. Put a note beside a node to state a
requirement that is not a node, such as "Requires level 5". A text belongs
to no tree, and it changes no rule.

- To add a text, click **Add** in the bar over the canvas, or right-click the
  canvas, and choose **New heading** or **New note**. Then type the text and
  press Enter. Ctrl+K has the same commands.
- To change a text, double-click it, or right-click it and choose **Edit
  text**.
- To move a text, drag it.
- To change a heading into a note, or a note into a heading, right-click the
  text.
- To delete a text, right-click it and choose **Delete text**. You can also
  click it and press Delete.
- Ctrl+K lists the commands of a text that you clicked.

A text syncs with the library, shows on the pinned board and travels in
exported files. The search does not find it.

## Arrange

**Arrange** in the bar over the canvas moves the nodes of the open category.
Each text moves with the node nearest to it, so a heading stays above its tree
and a note stays beside its node. The button appears when the category has
two or more nodes. Ctrl+K
has the same command: **Arrange nodes to fit the view**.

--8<-- "docs/index.md:arrange"

## The selected node

Click a node to select it. The canvas gives one colour to the selected node,
a second colour to the nodes it requires and a third colour to the nodes it
unlocks. The lines between them take the same colours.

The right bar opens and shows the details of the selected node. Click an empty
place on the canvas to close it.

- **Description.** Type a description of the node.
- **Labels.** Set or clear each label of the library on this node.
- **Shape.** Choose the outline of the node: rectangle, pill, diamond or
  hexagon. Use a shape for a kind of node, such as a milestone, so that a
  reader finds every node of that kind. A shape changes no rule.
- **Requires.** The prerequisites of the node.
- **Unlocks.** The nodes that this node unlocks.

## Labels

--8<-- "docs/index.md:labels"
Labels belong to the library, so every category uses the same labels.

- To add a label, click **+ Label** at the bottom edge of the canvas. On a
  phone, first tap the last button in the bar over the canvas. Then type the
  sign and the name of the label, and choose a colour.
- To change a label, click the button with three dots beside it, or right-click it.
- To delete a label, open it in the same way and click **Delete label**.
- To put a label on a node, right-click the node, choose **Labels…** and
  choose the label. You can also use **Labels** in the right bar.

## Next steps

Click a label at the bottom edge of the canvas. On a phone, first tap the last
button in the bar over the canvas. The canvas highlights each node that does not
carry the label and that a node with the label unlocks. With a label named
"owned", the highlighted nodes are the ones you can get next.

Click the label again to remove the highlight.

## Pinned board

The pinned board shows every pinned category on one canvas, side by side.

- To pin a category, open its menu in the sidebar and choose **Pinned to the
  board**. Choose it again to remove the category from the board.
- To open the board, click **Pinned board** in the sidebar.

On the board you can rename a node, set its labels and its shape, and edit a
text. To add, move, link or delete nodes, or to add, move or delete a text,
open the category.

## Search and actions

Press Ctrl+K, or click **Search and actions** in the bar over the canvas. The menu
opens on up to five actions of the selected node or text and of the canvas.
Labels show there only when the other actions leave room. Where the page has no
such actions, the menu opens on actions of the library. When you type, it
searches the actions of the selected node or text, the canvas, the open
category and the library, and the label highlights.

- To find an action, type a part of its name.
- To find a category, type a part of its name. To find a node, type a part of
  its name or its description.
- To go to a result, click it. A node result opens its category, selects the
  node and puts it in the middle of the canvas.

## Undo and redo

Press Ctrl+Z to undo your last change to the open library. Press Ctrl+Shift+Z or
Ctrl+Y to redo it. The bar over the canvas has an undo button and a redo button
for a screen with no keyboard.

- One action is one step. Changes that follow one another within half a
  second are one step together, so one undo takes back a burst of typing.
- Undo takes back only your changes. The changes of the people you share the
  library with stay.
- Undo leaves the name of the library alone.
- In a text field, Ctrl+Z undoes the typing in that field.
- The app keeps the last 100 steps of each library. They stay while you work
  in another library, so you can come back and undo. The app keeps them for
  the last eight libraries that you closed, and forgets the steps of an older
  library. It also forgets them when you reload the page or delete the library.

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
- To delete a saved theme, pick it and click the button that starts
  with **Delete theme**. The canvas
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
- To add the example library, add `#demo` to the address of the app. The app
  adds a library named "Example library" and opens it. Each visit adds one
  more.
- To go back to the open library from the page of a view link, click
  **Technologia** at the top of the sidebar.

The same menu exports and imports files. Read
[Sharing and files](sharing.md) for those commands.

### Save a library online

A site can run a save service. The foot of the sidebar then shows **Log in**,
and **Account** once you are logged in. The bar
over the canvas says **Saved or loaded online** when this device saved or
loaded an online copy of the open library, and **On this device** when it
knows of none. The words stay when you log out or use another login. A phone
leaves these words out. Once you are logged in, the bar also shows **Save online**, and
**Online copies…** in the library menu lists your saved libraries.

- To save the open library, click **Save online**. When a copy is already
  saved online, the save puts the whole library in its place. The app first
  lists what the save changes in the online copy, and you confirm or cancel.
  Nothing is saved in the background: you start every save.
- To see what is saved, open the library menu and choose **Online copies…**. Each online copy has
  **Load**, **View link** and **Delete**. The button reads **View link: on**
  while the link is on.
- **Load** opens the online copy. When your device holds a copy of that
  library, the app asks what to do. **Replace the copy on this device** opens
  that copy and lists what the load changes in it. Confirm, and the online
  copy takes its place. **Add a new library** keeps both, and gives the
  new one another name.
- **Delete** removes the online copy. The copy on your device stays.

The list shows the library name, the theme, and each category, node,
reference, text, line and label that is added, changed or removed. A change
to a saved theme shows as the theme. A category that
only one copy holds is one row. When the two copies are the same, the app
says so and replaces nothing.

When another device saved the library after your device last saved or loaded
it, the list of a save says so. The save then replaces the work from that
device. The app refuses a save or a load when the online copy changes
after it made the list. It also refuses when the copy on your device changes
after the list. Start again to see the new list. The app does
not merge two copies.

One online copy can take 1 MB. You can keep 100 online copies, and
10 MB in total.

Log in with the same passkey on a second device, and load the library there.

### Keep your access

A passkey can be lost with its device. Two things keep your access.

- **Recovery codes.** When you sign up, the app asks for a name for your
  passkey, then shows eight codes one time.
  Keep them in a safe place. To log in with no passkey, click **Log in**, type
  one code and click **Use the code**. Each code works once.
- **More passkeys.** Click **Account**, then **Add a passkey**, on each
  device that you use. The app asks for a name first, such as "Phone". You
  can leave the name empty. The list shows each passkey with its name and
  the day you made it. **Rename** changes the name. **Remove** deletes a
  passkey that you no longer have. The last passkey has no **Remove** button.

**Make new codes** under **Account** gives a new set. The old set
stops working. If you lose every passkey and every code, nobody can log you in
again.

### End the logins of another person

A login lasts 30 days in each browser. If another person can have one of your
logins, click **Account**, then **Log them out** beside **Other browsers**. Only the browser
that you use stays logged in. New recovery codes and a removed passkey also end
every other login.

To add a passkey, remove a passkey or make new recovery codes, you need a
login that started in the last ten minutes. With an older login, the app asks
for your passkey first. If you have no passkey, log out, then log in with a
recovery code. That login spends the code.

### Take a public nickname

A nickname is a name that the public sees for you. The page of each of your
view links shows it as **Curated by**. You need no nickname: without one, the
page shows no name. A nickname never logs you in.

1. Click **Account** at the foot of the sidebar.
2. Beside **Nickname**, click **Choose**.
3. Type a nickname, or click **Suggest** for a random one, such as
   `calm-otter-7`.
4. Click **Save**.

Everyone who has one of your view links sees the nickname, so do not use your
real name. A nickname has 3 to 40 characters: the letters `a` to `z`, digits
and hyphens. It starts and ends with a letter or a digit. The service keeps
it in small letters. The service refuses a nickname that another owner has,
and a reserved one, such as `admin`. After a refusal, the question opens again
with the reason and the name that you typed.

To change the nickname, click **Change**. To have none, save an
empty one. Another owner can then take the nickname that you left. Without a
nickname, your [named view links](#name-a-view-link) lose their names.

### Show an online copy with a view link

A view link shows the online copy of a library to everyone who has the link.
They need no login, and they cannot change the online copy.

1. Open the library and click **Share** in the bar over the canvas.
2. Open the **View link** tab and click **Save and make a view
   link**. The button saves the library online and turns the link on.
3. Click **Copy link** and send the link.

Before you log in, the panel shows **Log in** and **Sign up** in place of
that button. When the library is already saved online, the button reads
**Turn on the view link**, and it saves nothing.

The link shows the online copy. To show your later changes, click
**Save again** in the panel. The app lists what the save changes, and you
confirm or cancel.

**Online copies…** in the library menu has the same link: click **View
link** beside a library. Use it for a library that is not open.

The page of the link shows the library as the app shows it: the sidebar with
the pinned board and every category, the labels, the details of a node, and
the search. Under the library name it shows your
[nickname](#take-a-public-nickname) after **Curated by**, when you have one. It
shows no login and no **Share**. A visitor cannot add, change
or delete a node, a line, a text, a label or a category.

A visitor can move things on that page. They drag a node or a text, and
**Arrange** arranges a category. **Theme…** in the bar over the canvas changes
the theme. Only the visitor sees these changes, and the page saves none of them:
they end when the visitor leaves or reloads the page.

**Copy to this device** in the sidebar of that page puts a copy of the
library on the device of the visitor, where they can change it. The copy
holds the library as the page shows it, with the moves and the theme of the
visitor.

To end the link, click **Turn off the view link**. The address then shows
that nothing is there. A link that you turn on later has a new address. The
link also ends when you delete the online copy.

The service answers 60 requests for view links from one network address in a
minute. All the IPv6 addresses of one network count as one address.

### Name a view link

A view link can have a name, and then a second address opens the library:
`<site>/l/<nickname>/<name>`. The person who runs the service decides who may
name view links. When you may, the panel of a view link shows **Name the
link**. The button works when the view link is on.

1. Take a [nickname](#take-a-public-nickname). The address holds it.
2. Click **Name the link**, type a name and click **Save**.
3. Click **Copy link** under the new address and send the link.

A name follows the rule of a nickname: 3 to 40 characters of `a` to `z`,
digits and hyphens, with no hyphen at either end. Two of your view links
cannot have one name. Another owner can use the same name, because their
address holds their nickname.

Anyone can guess a named address, so a library with a named link is public.
The link with the random address works as before.

To change the name, click **Change the name**. To have none, save an empty
one. The name also goes when you turn the link off.

When you change your nickname, your links keep their names, and their
addresses hold the new nickname. The old addresses stop working. Another
owner can then take the old nickname, and with the right to name view links
they can put a library of their own at an old address.

When you remove your nickname, all your view links lose their names. The links
with the random addresses work as before. The names do not come back with a new
nickname: name each link again.
