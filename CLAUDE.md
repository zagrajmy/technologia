# Technologia

Browser-only tree manager. No backend except the stateless `y-webrtc`
signaling server.

## Commands

- Gate before commit: `mise run fullcheck` (oxfmt, oxlint, `tsc --noEmit`, Vitest with coverage thresholds).
- Mutation tests: `mise run mutation` (Stryker, about two minutes). It fails when a mutant survives. The report lands in `reports/mutation/`.
- Narrow runs: `aube exec oxlint <path>`, `aube exec vitest run <path>`.
- Packages: `aube add <pkg>`, `aube add -D <pkg>`. Not npm, pnpm or yarn.
- App: `mise run dev`. Signaling: `mise run signaling`.
- Standards: `exemplar check .`. Debt: `mise run debt`.
- Docs site: `mise run site:build`. It is strict: a broken internal link or anchor
  fails it. Web addresses are not checked.

## Architecture, model and tests

@docs/architecture.md
