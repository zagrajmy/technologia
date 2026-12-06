---
description: "Technologia code layout for contributors: the GLIMPSE layers under src/, the import rules oxlint enforces, the data model, the tests and the commit gate."
---

# Architecture

--8<-- "README.md:develop"

## Import rules

Each layer imports only the layers named here. `.oxlintrc.json` holds the
rules, so `mise run fullcheck` fails on an import that breaks one.

| Layer                  | May import                                 |
| ---------------------- | ------------------------------------------ |
| `src/pacts.ts`         | Nothing                                    |
| `src/specs.ts`         | Nothing                                    |
| `src/mills.ts`         | `pacts` and `specs`. No Yjs, React or zod. |
| `src/links/`           | `pacts`. No React.                         |
| `src/gates/web/react/` | `pacts`. No Yjs or zod.                    |
| `src/inits.tsx`        | Every layer. It builds the services.       |

The interface reaches the services through `useServices()` and reads state
through `useWorkspace()`.

## Model

- A library holds categories and labels. A category is one canvas of nodes
  and edges.
- A tree has no record. It is a group of linked nodes.
- The store snapshot and the export file share one shape, so
  [the file format](file-format.md) also describes the stored data.
- Every write goes through a service in `mills`, then through
  `LibraryStoreProtocol.batch`.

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
