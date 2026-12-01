# Dyad benchmark fixtures

The standalone benchmark suite replays local test fixtures. Set `DYAD_EVAL_FIXTURE_URL` to an HTTP fixture server bound to 127.0.0.1 or ::1. Names of models in recorded data identify the fixtures. Their outputs do not verify an installed App or a live model.

For a real run, open Dyad through Nimi Home, choose its model in Model settings, and exercise the project in the original desktop workspace. The upstream vendor comparison and its historical methodology are available at [the pinned Dyad revision](https://github.com/dyad-sh/dyad/tree/fc5d8c1fde58c411c5b143f0af8130f9e9479ea9/src/__tests__/evals).

Run `pnpm exec vitest run src/__tests__/evals/recorded_calls.spec.ts` for recorded tool calls, or `pnpm run eval` for the fixture suites.
