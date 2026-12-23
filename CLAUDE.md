# Technologia

Tree manager that runs in the browser. Two optional servers stand next to it:
the stateless `y-webrtc` signaling server and the save service, which knows
owners by passkey and keeps them in PostgreSQL.

## Commands

- Gate before commit: `mise run fullcheck` (oxfmt, oxlint, `tsc --noEmit`, Vitest with coverage thresholds).
- Mutation tests: `mise run mutation` (Stryker). It fails below a score of 99, because correct code can leave a mutant that no test can catch. Read the survivors in `reports/mutation/`: add a test for each one that a test can catch.
- Narrow runs: `aube exec oxlint <path>`, `aube exec vitest run <path>`.
- Packages: `aube add <pkg>`, `aube add -D <pkg>`. Not npm, pnpm or yarn.
- App with the save service: `mise run dev`. Each one alone: `mise run app`, `mise run service`. Signaling: `mise run signaling`.
- Standards: `exemplar check .`. Debt: `mise run debt`.
- Docs site: `mise run site:build`. It is strict: a broken internal link or anchor
  fails it. Web addresses are not checked.

## Architecture, model and tests

@docs/architecture.md
