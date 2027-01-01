---
description: "Technologia file format, version 1: the JSON structure of categories, nodes, edges, labels and texts, every field and rule, and an example to give a language model."
---

# Technologia file format, version 1

A Technologia file is one JSON object. It holds categories and labels. Import
it with **Library menu → Import from a file…**.

This page is complete on its own. To have a language model write a file, paste
the whole page and add your request at the end.

## Structure

```text
file
├─ version      the number 1
├─ theme        optional: the look of the canvas
├─ themes       optional: object: theme id → saved theme
├─ labels       object: label id → label
├─ texts        optional: object: text id → text
└─ categories   object: category id → category
   └─ category
      ├─ name
      ├─ pinned
      ├─ nodes   object: node id → node or reference
      └─ edges   object: edge id → edge
```

A category is one canvas. A tree is a group of linked nodes on that canvas, so
a file has no "tree" object. One category can hold several trees: leave them
unlinked and place them apart.

## Fields

Every field is required, except `theme`, `themes`, `texts`, the colours in a
theme and the `shape` of a node.
Add no other fields.

### File

| Field        | Type   | Rule                                         |
| ------------ | ------ | -------------------------------------------- |
| `version`    | number | Always `1`.                                  |
| `theme`      | object | Optional. See [Theme](#theme).               |
| `themes`     | object | Optional. See [Saved theme](#saved-theme).   |
| `labels`     | object | Label id → label. May be `{}`.               |
| `texts`      | object | Optional. Text id → text. See [Text](#text). |
| `categories` | object | Category id → category. May be `{}`.         |

### Theme

The theme sets the colours and the grid of the canvas. Leave `theme` out to
keep the theme of the library that imports the file. An export of the whole
library holds the theme. An export of one category does not.

| Field    | Type    | Rule                                                             |
| -------- | ------- | ---------------------------------------------------------------- |
| `preset` | string  | `"device"`, `"paper"`, `"night"`, `"parchment"` or `"contrast"`. |
| `grid`   | boolean | `true` draws the grid on the canvas.                             |

`"device"` is the look of a library without a theme: light or dark, as the
device is set. The other presets look the same on every device.

Each field below is optional. It replaces one colour of the preset with a hex
colour of six digits: `"#2f9e44"`. The `"device"` preset ignores these fields.

| Field        | Type   | Colour of                                        |
| ------------ | ------ | ------------------------------------------------ |
| `background` | string | The canvas.                                      |
| `node`       | string | The fill of a node.                              |
| `text`       | string | The text and the outline of a node.              |
| `link`       | string | The lines and the grid.                          |
| `ink`        | string | The headings, the notes and the next-step lines. |
| `selected`   | string | The selected node.                               |
| `requires`   | string | The nodes that the selected node requires.       |
| `unlocks`    | string | The nodes that the selected node unlocks.        |

```text
"theme": { "preset": "night", "grid": false, "background": "#101418" }
```

### Saved theme

`themes` holds the themes that a person saved under a name: theme id → saved
theme. A person picks one in the theme panel to make it the theme of the
library. An export of the whole library holds them. An export of one category
does not.

| Field    | Type   | Rule                                |
| -------- | ------ | ----------------------------------- |
| `name`   | string | Shown in the theme panel.           |
| `preset` | string | As `preset` of the [theme](#theme). |

A saved theme takes the same optional colour fields as the theme. It has no
`grid`.

The id `"unsaved"` holds the colours that a person changed and did not save.
The panel shows it as **Unsaved** and ignores its `name`.

```text
"themes": { "t1": { "name": "Chalk", "preset": "night", "node": "#101418" } }
```

### Label

A label marks nodes: "owned", "memorized by Habib", "planned".

| Field    | Type   | Rule                                                                   |
| -------- | ------ | ---------------------------------------------------------------------- |
| `name`   | string | Shown in the label list.                                               |
| `sign`   | string | One emoji or one character. Drawn on each node that carries the label. |
| `colour` | string | Background of the sign, as a hex colour: `"#2f9e44"`.                  |

A `colour` that is not a hex colour of six digits reads as `"#495057"`.

### Category

| Field    | Type    | Rule                                          |
| -------- | ------- | --------------------------------------------- |
| `name`   | string  | Shown in the sidebar.                         |
| `pinned` | boolean | `true` puts the category on the pinned board. |
| `nodes`  | object  | Node id → node. May be `{}`.                  |
| `edges`  | object  | Edge id → edge. May be `{}`.                  |

### Node

| Field         | Type   | Rule                                                                          |
| ------------- | ------ | ----------------------------------------------------------------------------- |
| `name`        | string | Shown on the node. Keep it under 30 characters.                               |
| `description` | string | Shown in the right bar. Use `""` for none.                                    |
| `x`           | number | Position of the left edge. Grows to the right.                                |
| `y`           | number | Position of the top edge. Grows downward.                                     |
| `labels`      | object | Label id → `true`, for each label the node carries. Use `{}` for none.        |
| `shape`       | string | Optional. `"pill"`, `"diamond"` or `"hexagon"`. Leave it out for a rectangle. |

### Reference

A reference stands for a node of another category, its original. Use it when
a node requires a node of another category: put a reference to that node in
the category, then add an edge from the reference.

A reference sits in `nodes` next to the nodes. It holds only its position and
its original. The app shows the name, the labels and the shape of the original
on it.

| Field | Type   | Rule                                                      |
| ----- | ------ | --------------------------------------------------------- |
| `x`   | number | Position of the left edge, as on a node.                  |
| `y`   | number | Position of the top edge, as on a node.                   |
| `ref` | object | The original: `categoryId` and `nodeId`, both as strings. |

| Field of `ref` | Type   | Rule                                      |
| -------------- | ------ | ----------------------------------------- |
| `categoryId`   | string | Id of the category of the original.       |
| `nodeId`       | string | Id of the original node in that category. |

### Text

A text is a heading or a note on the canvas of a category. Use a heading to
name a tree. Use a note for a requirement that is not a node, such as
"Requires level 5". A text belongs to no tree and has no edges.

The texts of every category sit together in `texts` at the top of the file.
Each text names its category.

| Field        | Type   | Rule                                            |
| ------------ | ------ | ----------------------------------------------- |
| `categoryId` | string | Id of the category that shows the text.         |
| `text`       | string | One line. The app wraps it at a width of 320.   |
| `x`          | number | Position of the left edge, as on a node.        |
| `y`          | number | Position of the top edge, as on a node.         |
| `size`       | string | `"heading"` for large text, `"note"` for small. |

The app shows no text whose `categoryId` names no category.

### Edge

An edge says that one node is a prerequisite of another.

| Field    | Type   | Rule                                          |
| -------- | ------ | --------------------------------------------- |
| `source` | string | Id of the prerequisite node.                  |
| `target` | string | Id of the node that the prerequisite unlocks. |

## Rules

The import checks that each field above is present and has the right type, and
fails when one does not. It does not check the rules below, and a file that
breaks one still imports, so the file must follow them. After the import, the app
hides the lines that break rule 4 and removes the lines that break rules 5 and 9. It follows a reference that names a reference to the node at the end. It shows a reference as "Missing node" when the end is missing. When a reference names a node of its own category, it removes the reference, and the links out of the reference start at that node instead. When a chain of references ends in the category of its first reference, it turns the last reference of the chain back into an empty node. When references
name each other in a ring, it turns one of them back into an empty node.

1. **Ids are object keys.** Use short lowercase words with hyphens:
   `"fire-magic"`, `"fireball"`.
2. **Ids are unique.** Label ids are unique in the file. Category ids are
   unique in the file. Node ids are unique in their category.
3. **An edge id is `source>target`.** The edge from `spark` to `fireball` has
   the id `"spark>fireball"`.
4. **An edge stays in one category.** `source` and `target` are node ids of
   the category that holds the edge. The app hides a line that misses a node,
   and an export leaves it out.
5. **No loops.** A node never leads back to itself, directly or through other
   nodes. The app removes one line of each loop it finds.
6. **A node's label ids exist** in the file's `labels`.
7. **A node may have several prerequisites** and may unlock several nodes.
8. **A reference names a node of another category** that is in the file or
   already in the library, and that is not a reference itself.
9. **A reference is never the `target` of an edge.** It can only be the
   `source`. The app removes a line that ends on a reference.

Import replaces by id. A category, label or text in the file overwrites the one with
the same id in the library, and adds it when the id is new. Use new ids to add
content without touching what is there. A theme in the file replaces the whole
theme of the library. A saved theme in the file replaces the saved theme with
the same id.

## Layout

A node is 180 wide and about 45 high. Positions have no unit; `0, 0` can be
anywhere.

- Put a prerequisite above the node it unlocks: `y` grows by 140 per step.
- Put nodes of the same step side by side: `x` grows by 240 per node.
- Centre a node under its prerequisites where you can, so that lines cross
  less.
- Leave 400 or more between two separate trees in one category.
- Put the heading of a tree 80 above its top node. Put a note beside the node
  it tells about, 200 or more to the right of the left edge of that node.

## Example

Two trees in one category, and a second category. "Spark" carries the label
"owned". "Campfire" requires "Spark" of the other category through a
reference. Each tree has a heading, and a note stands beside "Ice lance".

```json
{
  "version": 1,
  "labels": {
    "owned": { "name": "Owned", "sign": "★", "colour": "#2f9e44" },
    "planned": { "name": "Planned", "sign": "→", "colour": "#1971c2" }
  },
  "texts": {
    "fire-heading": {
      "categoryId": "magic",
      "text": "Fire",
      "x": 120,
      "y": -80,
      "size": "heading"
    },
    "frost-heading": {
      "categoryId": "magic",
      "text": "Frost",
      "x": 760,
      "y": -80,
      "size": "heading"
    },
    "lance-note": {
      "categoryId": "magic",
      "text": "Requires level 5",
      "x": 960,
      "y": 150,
      "size": "note"
    }
  },
  "categories": {
    "magic": {
      "name": "Magic",
      "pinned": true,
      "nodes": {
        "spark": {
          "name": "Spark",
          "description": "A small flame. The first spell of every fire mage.",
          "x": 120,
          "y": 0,
          "labels": { "owned": true }
        },
        "fireball": {
          "name": "Fireball",
          "description": "Throws a ball of fire.",
          "x": 0,
          "y": 140,
          "labels": { "planned": true },
          "shape": "hexagon"
        },
        "fire-shield": {
          "name": "Fire shield",
          "description": "",
          "x": 240,
          "y": 140,
          "labels": {}
        },
        "inferno": {
          "name": "Inferno",
          "description": "Needs both Fireball and Fire shield.",
          "x": 120,
          "y": 280,
          "labels": {}
        },
        "frost-touch": {
          "name": "Frost touch",
          "description": "The start of a second tree.",
          "x": 760,
          "y": 0,
          "labels": {}
        },
        "ice-lance": {
          "name": "Ice lance",
          "description": "",
          "x": 760,
          "y": 140,
          "labels": {}
        }
      },
      "edges": {
        "spark>fireball": { "source": "spark", "target": "fireball" },
        "spark>fire-shield": { "source": "spark", "target": "fire-shield" },
        "fireball>inferno": { "source": "fireball", "target": "inferno" },
        "fire-shield>inferno": { "source": "fire-shield", "target": "inferno" },
        "frost-touch>ice-lance": { "source": "frost-touch", "target": "ice-lance" }
      }
    },
    "crafting": {
      "name": "Crafting",
      "pinned": false,
      "nodes": {
        "spark-ref": {
          "x": 0,
          "y": 0,
          "ref": { "categoryId": "magic", "nodeId": "spark" }
        },
        "campfire": {
          "name": "Campfire",
          "description": "",
          "x": 0,
          "y": 140,
          "labels": {}
        }
      },
      "edges": {
        "spark-ref>campfire": { "source": "spark-ref", "target": "campfire" }
      }
    }
  }
}
```

## Request for a language model

Add this under the page, with your own subject:

```text
Write a Technologia file, version 1, for: <subject, for example "the wizard
spells of D&D 5e, levels 1 to 3, one category per school">.

- Follow every field, rule and layout guide above.
- Answer with one JSON object and nothing else.
- Before you answer, check: each edge id is "source>target", each edge joins
  two nodes of its own category, no loop exists, each label id on a node
  exists in "labels", each reference names a node of another category,
  no edge ends on a reference and each text names a category of the file.
```
