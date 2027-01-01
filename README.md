# Technologia

[![CI](https://github.com/zagrajmy/technologia/actions/workflows/ci.yml/badge.svg)](https://github.com/zagrajmy/technologia/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/zagrajmy/technologia)](https://github.com/zagrajmy/technologia/releases/latest)
[![License: MIT](https://img.shields.io/github/license/zagrajmy/technologia)](LICENSE)

A tech tree manager that runs in the browser. Use it for spells, skills,
technologies, a family tree, or anything else where one thing leads to the
next.

<!-- --8<-- [start:try-it] -->

Try it at [tech.radekmg.pl](https://tech.radekmg.pl/), or open the
[example library](https://tech.radekmg.pl#demo). The app needs no account.

<!-- --8<-- [end:try-it] -->

![The example library in Technologia: the list of categories, the Fire spell tree on the canvas and the panel of the Shape Fire node](docs/assets/demo.png)

The name comes from the "Technologia!" meme.

## What it does

- **Trees.** Add nodes to a canvas and link each prerequisite to the node it
  unlocks. The app refuses a line that would close a loop.
- **Categories.** A category is one canvas. A node can require a node of
  another category.
- **Labels and next steps.** Give a node a label, such as "owned by Rahul".
  Click the label, and the canvas highlights every node you can reach next.
- **Sharing.** An invite link lets other people change the library with you,
  live.
- **Files.** Export a library to a JSON file and import it again. A language
  model can write a whole tree in the
  [file format](https://technologia.fancysnake.dev/file-format/).
- **Saving online.** A site can run the save service. You then log in with a
  passkey, load a library on another device and show it with a view link.

The [documentation](https://technologia.fancysnake.dev) lists every feature,
and [Using the app](https://technologia.fancysnake.dev/guide/) gives the
steps for each task. The [mission](https://technologia.fancysnake.dev/mission/)
says why the app exists and what it is not.

## How it fits together

![The parts of Technologia: your browser holds the app and your libraries, exports and imports JSON files, and shares a library with other people by a link. Two optional servers stand next to it: the signaling server, and the save service that keeps a copy for your other device and for a view link.](docs/assets/parts.svg)

[Sharing and files](https://technologia.fancysnake.dev/sharing/) tells where
the data lives and what each server keeps.

## Run it

<!-- --8<-- [start:run] -->

You need [mise](https://mise.jdx.dev). It installs every other tool.

```bash
mise install
mise run install      # Node packages, through aube
mise run signaling    # the signaling server, on port 4444
mise run dev          # the app, and the save service on port 4445
```

<!-- --8<-- [end:run] -->

[Getting started](https://technologia.fancysnake.dev/getting-started/)
explains the settings. [Deploy](https://technologia.fancysnake.dev/deploy/)
covers a static host, Docker, Coolify and backups.

## Develop

<!-- --8<-- [start:develop] -->

```bash
mise run fullcheck    # the gate before a commit: format, lint, types, tests with coverage
mise run mutation     # mutation tests; fails below a score of 99
mise run debt         # fails when the branch adds debt that tingle measures
mise run site:dev     # the documentation site, with live reload
mise run site:build   # the documentation site, into site/
```

<!-- --8<-- [end:develop] -->

[Architecture](https://technologia.fancysnake.dev/architecture/) describes
the code layers, the data model and the tests.
