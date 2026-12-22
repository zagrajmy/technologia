# Technologia

A tech tree manager that runs in the browser. Use it for spells, skills,
technologies, or anything else where one thing unlocks the next.

The name comes from the "Technologia!" meme.

Documentation is at [technologia.fancysnake.dev](https://technologia.fancysnake.dev).

## What it does

<!-- --8<-- [start:what-it-does] -->

- **Categories.** A category is one canvas. You switch between categories in
  the sidebar.
- **Trees.**
  <!-- --8<-- [start:trees] -->
  A group of linked nodes on a canvas is a tree. A node with no links is a
  tree of one, so you start a new tree by adding a node.
  <!-- --8<-- [end:trees] -->
- **Links.** Drag from the bottom dot of a prerequisite to the top dot of the
  node it unlocks.
  <!-- --8<-- [start:loops] -->
  The app refuses a link that would close a loop. When two people close a
  loop at the same moment, the app removes one of its links.
  <!-- --8<-- [end:loops] -->
- **References.** A node can require a node of another category. Put a
  reference to that node on the canvas and link from it. The reference shows
  the name and the labels of the original and leads to it.
- **Arrange.** "Arrange to fit" moves the nodes of a category.
  <!-- --8<-- [start:arrange] -->
  The command puts each node below what it requires, and the trees side by
  side, inside the part of the canvas you see. A row that is too long
  continues on the next row.
  <!-- --8<-- [end:arrange] -->
- **Node details.** Click a node. The right bar shows its description, its
  labels, the nodes it requires and the nodes it unlocks.
- **Labels.**
  <!-- --8<-- [start:labels] -->
  A label has a name, a sign and a colour: "owned by Rahul", a green star. A
  node shows the sign of each label it carries.
  <!-- --8<-- [end:labels] -->
- **Next steps.** Click a label in the top right corner. The canvas highlights
  every node you can reach next from the nodes that carry the label.
- **Search and actions.** Ctrl+K opens one menu. It lists the actions of the
  canvas, the selected node, the open category and the library, and the label
  highlights. It also finds categories and nodes by name or description.
- **Pinned board.** Pin the categories you use. The board shows all of them on
  one canvas.
- **Sharing.** "Share" makes a link. Everyone who opens it sees the whole
  library and can change it. Each person keeps a copy.
- **Themes.** Pick a pre-made theme for the canvas of a library, replace
  single colours, save them as a named theme and hide the grid. Everyone who shares the library sees it.
- **Libraries.** A library holds categories and labels. Create, rename,
  switch and delete libraries in the menu at the top of the sidebar.
- **Files.** Export a library or one category to a JSON file. Import adds the
  file's content to the open library. A category or label in the file
  replaces the one with the same id, so importing an old export removes the
  nodes added since. [The file format](https://technologia.fancysnake.dev/file-format/) is written so
  that you can paste it into a language model and ask for a whole tree.

<!-- --8<-- [start:menus] -->

Right-click the canvas, a node, a link or a category to see what you can do
with it. Double-click a name to change it.
<!-- --8<-- [end:menus] -->
<!-- --8<-- [end:what-it-does] -->

[Using the app](https://technologia.fancysnake.dev/guide/) gives the steps
for each task.

## Where the data lives

<!-- --8<-- [start:data] -->

The app has no database. A library lives in the browser's IndexedDB, and in
the files you export. Shared changes travel between browsers over WebRTC.

WebRTC needs a signaling server so that two browsers can find each other. The
server passes connection messages and stores nothing. A share link works while
at least one person has the library open and shared.
<!-- --8<-- [end:data] -->

## Run it

<!-- --8<-- [start:run] -->

You need [mise](https://mise.jdx.dev). It installs every other tool.

```bash
mise install
mise run install      # Node packages, through aube
mise run signaling    # the signaling server, on port 4444
mise run dev          # the app
```

The app connects to `/signaling` on the address of the page. The dev server
passes that path to the signaling server on port 4444. To use a signaling
server on another host, set `VITE_SIGNALING_URL` to its address when you build.
<!-- --8<-- [end:run] -->

## Deploy it

<!-- --8<-- [start:deploy] -->

`mise run build` writes a static site to `dist/`. Any static host can serve it
over HTTPS. Browsers give the app the random ids it needs only on HTTPS or on
`localhost`, so over plain HTTP the page stays blank.

Run the signaling server where browsers can reach it:
`PORT=4444 mise run signaling`. A site served over HTTPS needs a `wss://`
address, so put the server behind a proxy that terminates TLS. If the proxy
serves it at `/signaling` on the site's own address, the app needs no setting.
Otherwise set `VITE_SIGNALING_URL` to that address when you build.

The app uses public STUN servers and no TURN server. Two people who are both
behind strict firewalls may fail to connect.
<!-- --8<-- [end:deploy] -->

### Docker

<!-- --8<-- [start:docker] -->

`docker/Dockerfile` builds one image that holds both parts. Caddy serves the
site on port 8080 and passes `/signaling` to the signaling server. Put a proxy
that terminates TLS in front of it.

```bash
docker build -f docker/Dockerfile -t technologia .
docker run -p 8080:8080 technologia
```

<!-- --8<-- [end:docker] -->

### Coolify

<!-- --8<-- [start:coolify] -->

The "Deploy to Coolify" workflow builds the image for `tech.radekmg.pl`,
pushes it to GHCR and tells Coolify to deploy it. You start it by hand, and a
reviewer of the `tech.radekmg.pl` GitHub Environment must approve each run.
To roll back, run the workflow on an older commit.

The Coolify application uses the "Docker Image" build pack with the image
`ghcr.io/zagrajmy/technologia`, the domain `https://tech.radekmg.pl` and the
exposed port 8080. The GitHub Environment holds three settings:

| Setting            | Kind     | Holds                                |
| ------------------ | -------- | ------------------------------------ |
| `COOLIFY_URL`      | variable | Address of the Coolify instance      |
| `COOLIFY_APP_UUID` | variable | UUID of the Coolify application      |
| `COOLIFY_TOKEN`    | secret   | Coolify API token that may deploy it |

<!-- --8<-- [end:coolify] -->

## Develop

<!-- --8<-- [start:develop] -->

```bash
mise run fullcheck    # the gate before a commit: format, lint, types, tests with coverage
mise run mutation     # mutation tests, about two minutes; fails below a score of 99
mise run debt         # fails when the branch adds debt that tingle measures
mise run site:dev     # the documentation site, with live reload
mise run site:build   # the documentation site, into site/
```

The documentation site is MkDocs Material, built from `docs/`. The build is
strict: a broken link between pages or a broken anchor fails it. The build
does not check web addresses.

[exemplar](https://exemplar.fancysnake.dev) checks the repository's setup
against shared standards. [tingle](https://tingle.fancysnake.dev) counts
suppressed lint rules, type escapes and similar debt.
<!-- --8<-- [end:develop] -->

[Architecture](https://technologia.fancysnake.dev/architecture/) describes
the code layers, the data model and the tests.
