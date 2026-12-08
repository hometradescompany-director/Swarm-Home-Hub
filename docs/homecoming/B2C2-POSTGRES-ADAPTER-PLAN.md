# Homecoming B2c2 — PostgreSQL adapter and qualification

Status: implementation brief, not implementation or production approval.
Parent: PR #539, commit 5e2c6320e66e9b59e753b3c3c5330f4725b75940. Preserve the draft stack; do not merge or deploy.

## Objective
Connect the existing EventJournal and AtlasDeliveryLedger interfaces to the Swarm-owned candidate schema in storage/postgres/homecoming-candidate.sql. Reuse the existing publisher, domain types, and contracts; do not create a parallel event pipeline.

## Implementation
- Read repository instructions, docs/ATLAS_EVENT_DELIVERY.md, src/events/journal.ts, src/integrations/atlas/event-delivery.ts, candidate SQL, and existing tests before edits.
- Select a compatible PostgreSQL driver with pinned dependency and lockfile changes, or use the existing supported runtime driver with explicit compatibility evidence. Keep database code out of the browser bundle.
- Implement append, per-residence ordered reads, bounded pages, receipt reads/writes and cursor reads/writes. Bind journal identity across journal and ledger, refuse mismatch and missing schema. Use parameterized SQL and validate returned values. Preserve predecessor, capacity, timestamp and event identity semantics; map capacity conflicts to HabitatCapacityConflict. Avoid unbounded full-journal reads in the publisher.
- Pin one database connection and transaction for the complete exclusive sweep; prevent overlap, stale writes, accidental pool connection switching and autocommit ownership. Use bounded timeouts, rollback and release on failure; discard uncertain or broken connections. Treat unknown commit status as ambiguous, never as success. Do not allow unrelated asynchronous callers to borrow the active sweep transaction.
- Provide narrowly scoped database access through reviewed functions, with a separate non-login owner and runtime role; no direct table mutation, role escalation, public execution or secret exposure. Set safe search paths and explicitly qualify objects. Keep schema setup and runtime grants separate from application startup.
- Keep production delivery closed until qualification and explicit activation. No live Atlas, external provider, real credentials, production DB, deployment or publication. Use synthetic sink acknowledgements only.
- Review candidate semantics against the existing reference implementation; correct discrepancies without rewriting history. Record any unresolved tradeoffs (including long transactions over external work and replay ambiguity). Do not claim remote exactly-once delivery.

## Regression gates
Run ordinary repository CI plus a disposable PostgreSQL integration suite using synthetic data and independent connections/processes:
1. Journal append/read/page parity, duplicate rejection, stale predecessor, timestamp validation, capacity conflict and concurrent admission; no position gaps after rollback.
2. Stable identity survives reconnect; wrong journal identity and malformed database responses refuse.
3. Publisher delivers with candidate adapters in fixture mode, persists receipts/cursor and resumes after recreation; repeated synthetic remote ACK is idempotent.
4. Competing workers cannot own the same sweep; outside/stale ownership and direct unauthorized table writes refuse. Test runtime role grants, PUBLIC refusal and owner/runtime separation.
5. Force actual backend connection termination during a sweep after a synthetic ACK but before persistence/commit; prove transaction rollback, ownership release, reconnect/replay with same event ID, no false success. Also exercise commit failure/ambiguity and timeouts where feasible; distinguish simulated faults from actual DB faults.
6. Existing B2a/B2b/B2c1 proofs remain green, browser build unaffected, no credentials in logs. Use fresh isolated databases and no live network pairing.
7. Capture exact commit, CI run links, test counts and whether each result is source-level, fixture-tested or disposable DB-tested. Production readiness and paired Atlas idempotency remain unverified.

## Handoff
Keep this PR draft. Prefer finishing B2c2 and connection-loss qualification together rather than inventing another slice; split only if a concrete blocker justifies it. Do not begin C (terminal work-result recovery) or D (live federation/credentials) here. Record remaining blockers and next safe start in the PR. No auto-merge.
