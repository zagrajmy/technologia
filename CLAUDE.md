# Technologia

Browser-only tree manager. No backend except the stateless `y-webrtc`
signaling server.

## Commands

- Gate before commit: `mise run fullcheck` (oxfmt, oxlint, `tsc --noEmit`, Vitest).
- Narrow runs: `aube exec oxlint <path>`, `aube exec vitest run <path>`.
- Packages: `aube add <pkg>`, `aube add -D <pkg>`. Not npm, pnpm or yarn.
- App: `mise run dev`. Signaling: `mise run signaling`.
- Standards: `exemplar check .`. Debt: `mise run debt`.
- Docs site: `mise run site:build`. It is strict: a broken link fails it.

## Architecture

GLIMPSE layers, in TypeScript. `.oxlintrc.json` enforces the import rules.

- `src/pacts.ts`: DTOs, write shapes, protocols, errors. Imports nothing.
- `src/specs.ts`: business constants. Only `mills` imports it.
- `src/mills.ts`: services and pure rules. Imports `pacts` and `specs` only.
- `src/links/{port}/{adapter}.ts`: `library/yjs`, `index/localstorage`,
  `file/browser`. Import `pacts` only.
- `src/gates/web/react/`: the interface. Imports `pacts` only. Reaches
  services through `useServices()`, state through `useWorkspace()`.
- `src/inits.tsx`: builds the services and renders the app. Reads env.
- `src/edges/`: empty.

## Model

- A category is one canvas of nodes and edges. A tree has no record: it is a
  group of linked nodes.
- The store snapshot and the export file share one shape (`LibraryDTO`,
  `LibraryFileDTO`).
- Every write goes through a service in `mills`, then
  `LibraryStoreProtocol.batch`.

## Tests

- `tests/unit/`: mills with mocked protocols, pure helpers.
- `tests/integration/links/`: adapters against real Yjs and fake IndexedDB.
- Gates have no automated tests.
