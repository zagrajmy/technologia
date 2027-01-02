# Contributing

Questions and ideas go to
[Discussions](https://github.com/zagrajmy/technologia/discussions). A bug or
a request goes to [an issue](https://github.com/zagrajmy/technologia/issues/new/choose).
The issues with the label
[good first issue](https://github.com/zagrajmy/technologia/contribute) are
small and need no knowledge of the whole code.

## Change the code

1. Install [mise](https://mise.jdx.dev), then run `mise install` and
   `mise run install`.
2. Read [Architecture](https://technologia.fancysnake.dev/architecture/). The
   layer rules are lint rules, so an import that breaks one fails the gate.
3. For a bug, first write a test that fails because of the bug.
4. Run `mise run fullcheck` before each commit. It formats, lints, checks
   the types and runs the tests with coverage thresholds.
5. Run `mise run mutation` before you ask for a review. It takes about 40
   minutes. On a pull request, CI takes most results from `main` and can miss a
   surviving mutant, so it does not replace this run. A failure there does not
   block the merge.
6. Open a pull request against `main` and name the issue that it closes.

[Develop](https://github.com/zagrajmy/technologia#develop) in the README
lists the other commands.

Everyone who takes part follows the [code of conduct](CODE_OF_CONDUCT.md).
