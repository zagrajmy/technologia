---
description: "Technologia code layout for contributors: the GLIMPSE layers under src/, the import rules oxlint enforces, the data model, the tests and the commit gate."
---

# Architecture

--8<-- "README.md:develop"

## Layers

The code follows the [GLIMPSE](https://glimpse.fancysnake.dev/) layers. Each
layer imports only the layers named here. `.oxlintrc.json` holds the rules, so
`mise run fullcheck` fails on an import that breaks one.

| Path                            | Holds                                              | May import                                 |
| ------------------------------- | -------------------------------------------------- | ------------------------------------------ |
| `src/pacts.ts`                  | DTOs, write shapes, protocols, errors              | Nothing                                    |
| `src/specs.ts`                  | Business constants                                 | Nothing                                    |
| `src/mills/{noun}.ts`           | Services and pure rules                            | `pacts` and `specs`. No Yjs, React or zod. |
| `src/links/{port}/{adapter}.ts` | The [adapters](#adapters)                          | `pacts`. No React.                         |
| `src/gates/web/react/`          | The interface                                      | `pacts`. No Yjs or zod.                    |
| `src/inits.tsx`                 | Builds the services, renders the app and reads env | Every layer                                |
| `src/edges/`                    | Nothing yet                                        |                                            |

The interface reaches the services through `useServices()` and reads state
through `useWorkspace()`.

## Model

- A library holds categories, labels, one theme and the saved themes. A category is one canvas of nodes
  and edges.
- A tree has no record. It is a group of linked nodes.
- A reference names a node of another category, its original. It sits among
  the nodes but holds only a position and the original. It has links of its
  own. The name and the labels come from the original when they are read.
- The store snapshot (`LibraryDTO`) and the export file (`LibraryFileDTO`)
  share the categories, the labels, the theme and the saved themes, so [the file format](file-format.md) also describes that part of
  the stored data. The snapshot also holds the library name. The file holds a
  version number instead, and its theme is optional.
- Every change to the content of a library goes through a service in `mills`,
  then through `LibraryStoreProtocol.batch`. The list of libraries and the
  deletion of a library do not use `batch`.

## Adapters

| Path                              | Does                                                  |
| --------------------------------- | ----------------------------------------------------- |
| `src/links/library/yjs.ts`        | Keeps a library in IndexedDB and syncs it over WebRTC |
| `src/links/index/localstorage.ts` | Keeps the list of libraries and the open one          |
| `src/links/file/browser.ts`       | Checks an imported file and writes an exported one    |

## Tests

| Path                       | Covers                                               |
| -------------------------- | ---------------------------------------------------- |
| `tests/unit/`              | The services with mocked protocols, and pure helpers |
| `tests/integration/links/` | The adapters against real Yjs and a fake IndexedDB   |

The interface has no automated tests. One integration test imports the
example on the [file format](file-format.md) page, so the page and the import
stay in step.
