# Technologia

[![CI](https://github.com/zagrajmy/technologia/actions/workflows/ci.yml/badge.svg)](https://github.com/zagrajmy/technologia/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/zagrajmy/technologia)](https://github.com/zagrajmy/technologia/releases/latest)
[![License: MIT](https://img.shields.io/github/license/zagrajmy/technologia)](LICENSE)

A tech tree manager that runs in the browser. Use it for spells, skills,
technologies, or anything else where one thing unlocks the next.

<!-- --8<-- [start:try-it] -->

Try it at [tech.radekmg.pl](https://tech.radekmg.pl/), or open the
[example library](https://tech.radekmg.pl#demo). The app needs no account.

<!-- --8<-- [end:try-it] -->

![The example library in Technologia: the list of categories, the Fire spell tree on the canvas and the panel of the Shape Fire node](docs/assets/demo.png)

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
- **References.** A node can require a node of another category. Right-click
  the node and choose the node it requires. A reference to that node goes
  above it, with a link. The reference shows the name and the labels of the
  original and leads to it.
- **Text on the canvas.** A heading names a tree, and a note states a
  requirement that is not a node. Right-click the canvas to add one.
- **Arrange.** "Arrange to fit" moves the nodes of a category.
  <!-- --8<-- [start:arrange] -->
  The command puts each node below what it requires, and the trees side by
  side, inside the part of the canvas you see. A row that is too long
  continues on the next row.
  <!-- --8<-- [end:arrange] -->
- **Node details.** Click a node. The right bar shows its description, its
  labels, its shape, the nodes it requires and the nodes it unlocks.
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
- **Undo and redo.** Ctrl+Z takes back your last change to the open library,
  and Ctrl+Shift+Z makes it again.
- **Pinned board.** Pin the categories you use. The board shows all of them on
  one canvas.
- **Sharing.** "Share" makes a link. Everyone who opens it sees the whole
  library and can change it. Each person keeps a copy.
- **Themes.** Pick a pre-made theme for the canvas of a library, replace
  single colours, save them as a named theme and hide the grid. Everyone who shares the library sees it.
- **Libraries.** A library holds categories, labels, the texts on its canvases and its themes. Create, rename,
  switch and delete libraries in the menu at the top of the sidebar.
- **Files.** Export a library or one category to a JSON file. Import adds the
  file's content to the open library. A category, label, text or saved theme in
  the file replaces the one with the same id, so importing an old export
  removes the nodes added since. A theme in the file replaces the theme of the
  library. [The file format](https://technologia.fancysnake.dev/file-format/) is written so
  that you can paste it into a language model and ask for a whole tree.
- **Example library.** Add `#demo` to the address of the app, as in
  [tech.radekmg.pl#demo](https://tech.radekmg.pl#demo). The app adds an
  example library to your device and opens it: spells of four elements and
  the technology of a space colony, with notes that explain the app. The
  library is yours, and nobody else sees your changes.

<!-- --8<-- [start:menus] -->

Right-click the canvas, a node, a link or a category to see what you can do
with it. Double-click a name to change it.
<!-- --8<-- [end:menus] -->
<!-- --8<-- [end:what-it-does] -->

[Using the app](https://technologia.fancysnake.dev/guide/) gives the steps
for each task.

## Where the data lives

<!-- --8<-- [start:data] -->

A library lives in the browser's IndexedDB, and in the files you export. A
site that runs the save service can also keep a copy. Shared changes travel between browsers over WebRTC.

WebRTC needs a signaling server so that two browsers can find each other. The
server passes connection messages and stores nothing. A share link works while
at least one person has the library open and shared.

A site can also run the save service, which is optional. The app then shows a
**Log in** button. The service knows an owner by a passkey and keeps no name,
no email and no password. It keeps the public key of each passkey in a
PostgreSQL database, with the label that the owner gives it. A new owner gets recovery codes, and one code logs the
owner in when the passkey is lost. The service keeps only the hash of a code.
A logged-in owner saves a library to the service and
loads it on another device. The owner can turn on a view link, which shows the
saved library to everyone who has the link. The service keeps a saved library
as its export file, not encrypted. Without the service the app shows no login, and everything else works.
<!-- --8<-- [end:data] -->

## Run it

<!-- --8<-- [start:run] -->

You need [mise](https://mise.jdx.dev). It installs every other tool.

```bash
mise install
mise run install      # Node packages, through aube
mise run signaling    # the signaling server, on port 4444
mise run dev          # the app, and the save service on port 4445
```

The app connects to `/signaling` on the address of the page. The dev server
passes that path to the signaling server on port 4444. To use a signaling
server on another host, set `VITE_SIGNALING_URL` to its address when you build.

The app asks `/api` on the address of the page for the save service, and the
dev server passes that path to port 4445. With no `DATABASE_URL` the service
keeps its data in the folder `.service-data`, so it needs no PostgreSQL on
your machine.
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

The save service is optional. `mise run service` builds it into
`dist-service/` and starts it. A proxy must serve it at `/api` on the address
of the app. It reads four settings:

| Setting        | Holds                                                  | Default                    |
| -------------- | ------------------------------------------------------ | -------------------------- |
| `APP_ORIGIN`   | Address of the app page, such as `https://example.org` | `http://localhost:5173`    |
| `DATABASE_URL` | Address of the PostgreSQL database                     | The folder `.service-data` |
| `PORT`         | Port the service listens on                            | `4445`                     |
| `PROXY_HOPS`   | Number of proxies between the browser and the service  | `0`                        |

A passkey is bound to the host name in `APP_ORIGIN`. If the host name changes,
every passkey stops working and no owner can log in. The service also
refuses every change that a page at another address sends.

The service lets one network address create five owners in an hour. Behind a
proxy it sees the address of the proxy, so set `PROXY_HOPS`. Each proxy must
add the address it heard from to the `X-Forwarded-For` header. With a number
that is too low, all users share one limit. With a number that is too high, a
client can write its own address and escape the limit.
<!-- --8<-- [end:deploy] -->

### Docker

<!-- --8<-- [start:docker] -->

`docker/Dockerfile` builds one image that holds the site, the signaling
server and the save service. Caddy serves the site on port 8080, passes
`/signaling` to the signaling server and passes `/api` to the save service.
Put a proxy that terminates TLS in front of it.

```bash
docker build -f docker/Dockerfile -t technologia .
docker run -p 8080:8080 technologia
```

The save service starts only when `DATABASE_URL` is set. Set `APP_ORIGIN`
with it:

```bash
docker run -p 8080:8080 \
  -e DATABASE_URL=postgres://user:password@host:5432/technologia \
  -e APP_ORIGIN=https://example.org \
  technologia
```

The service makes its tables in the database when it starts. The image sets
`PROXY_HOPS` to 2, for Caddy and one proxy in front of it. Change it if more
proxies stand in front of the image. Each proxy must trust the one before it,
or it drops the forwarded address, and then all browsers share one sign-up
limit.

<!-- --8<-- [end:docker] -->

### Coolify

<!-- --8<-- [start:coolify] -->

The "Deploy to Coolify" workflow builds the image for `tech.radekmg.pl`,
pushes it to GHCR and tells Coolify to deploy it. You start it by hand, and a
reviewer of the `tech.radekmg.pl` GitHub Environment must approve each run.
To roll back, run the workflow on an older commit.

The Coolify application uses the "Docker Image" build pack with the image
`ghcr.io/zagrajmy/technologia`, the domain `https://tech.radekmg.pl` and the
exposed port 8080. The GitHub Environment holds four settings:

| Setting            | Kind     | Holds                                                         |
| ------------------ | -------- | ------------------------------------------------------------- |
| `COOLIFY_URL`      | variable | Address of the Coolify instance                               |
| `COOLIFY_APP_UUID` | variable | UUID of the Coolify application                               |
| `COOLIFY_TOKEN`    | secret   | Coolify API token that may write to the application           |
| `DATABASE_URL`     | secret   | Address of a PostgreSQL database that the container can reach |

Before each deploy, the workflow writes two environment variables to the
Coolify application: `DATABASE_URL` from the secret, and `APP_ORIGIN` with
`https://tech.radekmg.pl`. It replaces a value that someone set in Coolify by
hand. Coolify locks `DATABASE_URL`, so it never shows the value again.

<!-- --8<-- [end:coolify] -->

### Backup

<!-- --8<-- [start:backup] -->

The save service keeps all its data in the database, and the container keeps
nothing. Back up that database.

With `DATABASE_URL` set, dump the PostgreSQL database:

```bash
pg_dump --format=custom --file=technologia.dump "$DATABASE_URL"
```

With no `DATABASE_URL`, the service keeps its data in the folder
`.service-data`. `pg_dump` cannot read that folder. Stop the service, then
copy the folder.

The dump holds every saved library, and the network addresses of recent
sign-ups, in readable form. Keep each backup private. Delete old backups on a
schedule, because the service removes an address at the first sign-up or login prompt that
starts an hour or more after the sign-up, but a backup keeps it.

Restore into an empty database, then start the service:

```bash
pg_restore --no-owner --dbname="$DATABASE_URL" technologia.dump
```

A restore returns the whole service to its state at the time of the backup.
Everything that changed after the backup is undone:

- A saved library that an owner made after the backup is gone. Each device
  still holds its own copy, so the owner can save it again.
- A library that an owner deleted after the backup comes back.
- A login that ended after the backup works again until it expires.
- A view link that an owner turned off after the backup is on again, and its
  old address shows the library to anyone. Ask owners to check their view
  links.
- A person who signed up after the backup cannot log in. The error is
  "Nobody signed up with this passkey". That person must sign up again before
  saving.

Passkeys that existed at the time of the backup work as before, if
`APP_ORIGIN` keeps its host name.

Run the backup on a schedule, and restore one backup as a test before you
rely on them.

<!-- --8<-- [end:backup] -->

## Develop

<!-- --8<-- [start:develop] -->

```bash
mise run fullcheck    # the gate before a commit: format, lint, types, tests with coverage
mise run mutation     # mutation tests; fails below a score of 99
mise run debt         # fails when the branch adds debt that tingle measures
mise run site:dev     # the documentation site, with live reload
mise run site:build   # the documentation site, into site/
```

CI runs the mutation tests only after a merge to `main`, and they take about 40
minutes. Run `mise run mutation` before you ask for a review.

The documentation site is MkDocs Material, built from `docs/`. The build is
strict: a broken link between pages or a broken anchor fails it. The build
does not check web addresses.

[exemplar](https://exemplar.fancysnake.dev) checks the repository's setup
against shared standards. [tingle](https://tingle.fancysnake.dev) counts
suppressed lint rules, type escapes and similar debt.
<!-- --8<-- [end:develop] -->

[Architecture](https://technologia.fancysnake.dev/architecture/) describes
the code layers, the data model and the tests.
