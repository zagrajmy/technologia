---
description: "Why Technologia exists, what it stands for, and what it deliberately is not."
---

# Mission

Technologia is a tree manager that runs in the browser: you put things that
depend on each other on a canvas, link each one to what it leads to, and see
the whole structure at once.

## Why it exists

Many things depend on each other: the spells of a game, the technology of a
colony in a novel, the generations of a dynasty. The dependencies form a
tree, but the place that holds the things is usually prose, a list or a
table, and none of them shows a tree. What comes first, what follows and what
is in reach stay in the head of the author.

A drawing tool shows boxes and arrows, but it does not know that they are a
tree. It accepts a loop, and it cannot tell what you can reach from where you
are.

Technologia keeps the tree itself, so anyone can see all of it, ask what
comes next and change it.

## What we believe

- **Any subject.** The app knows only that one node leads to another. What a
  node is and what a line means are yours to decide: a spell that unlocks a
  spell, an invention that needs an invention, a parent and a child.
- **Your way of working.** The app prescribes no method. A
  [description](guide.md#the-selected-node) is free text: one sentence, a
  page, or the address of a document kept elsewhere. A
  [label](guide.md#labels) means what you say it means.
- **A tree answers questions.** A structure you can see is also a structure
  you can ask. Mark some nodes with a label, and the canvas highlights the
  [next steps](guide.md#next-steps) from them.
- **A tree stays a tree.** A dependency that leads back to itself answers
  nothing, so the app refuses a [line](guide.md#lines) that would close a
  loop.
- **Reading and changing are equal.** A tree is material to work on, alone or
  together. An [invite link](sharing.md#share-a-library) lets everyone change
  the same library.
- **Open, with a low barrier.** The app needs no account, and the library
  lives in your browser. The code is open source, and anyone can
  [run it](deploy.md) on a server of their own. A library
  [exports](sharing.md#export-to-a-file) to a documented
  [file format](file-format.md), so nobody is locked in.

## What it is not

- **Not a diagram tool.** It draws trees of dependencies, not arbitrary
  shapes and arrows.
- **Not a rules engine.** It runs no game and judges no content. It shows
  what leads to what.
