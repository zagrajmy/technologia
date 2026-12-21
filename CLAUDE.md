# Technologia

Browser-only tree manager. No backend except the stateless `y-webrtc`
signaling server.

## Commands

- Gate before commit: `mise run fullcheck` (oxfmt, oxlint, `tsc --noEmit`, Vitest with coverage thresholds).
- Mutation tests: `mise run mutation` (Stryker, about two minutes). It fails below a score of 99, because correct code can leave a mutant that no test can catch. Read the survivors in `reports/mutation/`: add a test for each one that a test can catch.
- Narrow runs: `aube exec oxlint <path>`, `aube exec vitest run <path>`.
- Packages: `aube add <pkg>`, `aube add -D <pkg>`. Not npm, pnpm or yarn.
- App: `mise run dev`. Signaling: `mise run signaling`.
- Standards: `exemplar check .`. Debt: `mise run debt`.
- Docs site: `mise run site:build`. It is strict: a broken internal link or anchor
  fails it. Web addresses are not checked.

## Architecture, model and tests

@docs/architecture.md
