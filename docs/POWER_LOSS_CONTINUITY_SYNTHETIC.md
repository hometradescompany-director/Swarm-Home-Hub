# Power loss continuity — first synthetic slice (#544)

**Field:** Swarm Home Hub, [#544](https://github.com/hometradescompany-director/Swarm-Home-Hub/issues/544), related [#502](https://github.com/hometradescompany-director/Swarm-Home-Hub/issues/502).
**Baseline:** canonical `main` at `76142673d3bbf6be07316c5970f2b279d4845337`.
**State / phase:** synthetic proof, hardening; live continuity remains unverified.
No grade assigned. No Atlas authority, production state, credentials, dependencies
or workflows changed. No manually dispatched or scheduled jobs.

## Existing seams and bounded hypothesis

- `src/observability/provider-heartbeat.ts` projects freshness, independent of
  execution status. `recovery-candidate.ts` and `recovery-intent.ts` produce
  bounded reobservation intent, not authority.
- `src/integrations/atlas/work-result.ts` correlates the result to the work
  request and creates a deterministic result event ID for replay.
- `src/integrations/atlas/event-delivery.ts` already uses the event journal as
  its outbox, with replay on missing delivery receipt; do not add a parallel
  production truth store.
- `scripts/play.mjs` demonstrates the local runtime, not independent power or
  checkpoint availability. Physical-node power-state integration is outside
  this slice. #502 is related lineage, not verified live recovery.
- Hypothesis: an independently available acknowledged checkpoint, a fence at
  the receiving boundary, and idempotent result identity can preserve observed
  result continuity across a lost actor.

The new `tests/power-loss-continuity.test.js` combines real heartbeat/recovery
projections and the real Atlas result reporter with one explicitly synthetic,
sequential lease/checkpoint/receiver fixture. Disk JSON with atomic rename is
outside each disposable actor's memory, but on the same test host. The mock
receiver has no network connection; no production writes are possible. Grants
are test inputs, not authentic Atlas decisions. Freshness and expiry do not
confer authority.

## Scenario evidence

| Scenario | Expected and observed in this fixture |
|---|---|
| Stale heartbeat / transient partition | Reobserve-only intent; missing or invalid grant, fresh evidence, or unexpired lease blocks takeover; older delayed heartbeat cannot regress latest observation. |
| Abrupt actor loss after checkpoint acknowledgement | Fresh fixture instance reopens the request; generation 2 needs explicit synthetic fence/grant; prior-generation result and heartbeat rejected; missing checkpoint or mismatched grant rejected. |
| Result accepted, acknowledgement lost, actor returns | Same real deterministic result ID replays as duplicate, exactly one observed mock receiver effect; conflict rejected; stale receipt cannot overwrite; returning actor reconciles evidence without acquiring a lease. |

A serialized proof object checks checkpoint identity, last valid heartbeat,
synthetic transition reason, prior/current generation, result identity,
duplicate flag, observed effect count, and absence of authority implications.
This is a fixture assertion, not an authenticated production receipt.

## Local execution evidence

Observed 2026-12-12 in a local scratch checkout, Node v24.24.0, available Vitest
v4.1.11 (not canonical Bun), test blob `2fbe80d3b18dc0d510bf0ff5a144cb5e27af2b49`.
Baseline and candidate ran with the same available dependencies.

| Check | Baseline | Candidate |
|---|---|---|
| `npm run test:vitest` | 319 passed, 1 failed; 96 files passed / 2 failed | 322 passed, 1 failed; 97 files passed / 2 failed |
| Targeted Vitest (commands below) | Existing tests in full baseline | 15 passed / 5 files, including 3 new scenarios |
| Residence phase contract via Vitest | In full baseline | 1 passed / 1 file |
| `npm run typecheck` | Exit 2; Playwright missing | Same missing-Playwright errors; exit 2 |
| Canonical `bun run check` and browser proof | Not run | Blocked: Bun and Playwright not present |

Reproduce targeted checks with the repository's installed test runner:

```sh
bun test tests/power-loss-continuity.test.js tests/provider-heartbeat.test.ts tests/recovery-candidate.test.ts tests/atlas-work-result.test.ts tests/atlas-event-delivery.test.ts
bun run check
```

Actual local commands (exit 0):

```sh
./node_modules/.bin/vitest run tests/power-loss-continuity.test.js tests/provider-heartbeat.test.ts tests/recovery-candidate.test.ts tests/atlas-work-result.test.ts tests/atlas-event-delivery.test.ts
./node_modules/.bin/vitest run tests/residence-phase-contract.test.ts
```

Full Vitest exited 1 on both revisions: browser-workbench suite could not import
Playwright; Commons build test failed when TypeScript could not resolve the
same missing module. No new full-suite failure was observed. Baseline is NOT
green. Negative controls on disposable copies of the fixture (removed after
execution): removing receiving-side lease guard failed two assertions; removing
deduplication failed one (two effects instead of one); removing the independent
fence requirement failed one. Each exited 1 as expected; unchanged fixture
then passed again.

## Breathalyzer and limits

Only a new test and this receipt; no runtime export or migration, no network
endpoint, hosted job, or operating-system change. Rollback: revert these two
files. The synthetic store is sequential and does not establish crash-safe
fsync, independent hardware availability, atomic cross-process fencing/CAS,
clock trust, real receiver idempotency, exactly-once arbitrary side effects,
or real authority. A stale observation alone does not establish physical death.
No continuous observation window, physical battery test or paid execution
was performed. No GitHub-hosted runner result is claimed by local execution.

## Next start

Verify existing repository PR checks on standard runners (if available without
additional paid usage). Then inspect independently durable checkpoint storage,
trusted lease generation enforcement and authoritative receiving-side
deduplication; prove concurrency, crash consistency and actual replay at those
boundaries before any live alternate runtime is eligible. Keep heartbeat
observation separate from authorized execution. Do not close #544 from this
fixture or activate a recurring workflow.
