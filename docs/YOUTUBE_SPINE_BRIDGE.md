# YouTube Spine Bridge v0.1 — synthetic seed

Status: proposed, synthetic-only, not deployed. The bridge is a generic
integration boundary, not the proprietary Spine kernel or a YouTube service.

## Contract

- A caller constructs a synthetic grant for one numeric fixture run and channel,
  with explicit UTC start and expiry. These are test values, not OAuth credentials
  or evidence of real user consent.
- Accept only exact fixture envelopes: `mode: "synthetic"`, numeric positive
  safe-integer `channel` and `event`, `kind` of `video.uploaded` or
  `video.metadata_changed`, and canonical UTC `occurredAt`.
- A caller supplies monotonically nondecreasing fixture evaluation time.
  Reject events before grant or after receipt time, foreign channels, extra
  fields, live-shaped payloads, and expired or revoked grants.
- An accepted fixture projects the existing public provenance receipt and
  external observation contracts. IDs are fixture-local, not hashes; the
  standing is hypothesis, and no authority is attached. The caller must not
  reuse a run identity across independent simulations.
- Exact replay returns duplicate without a receipt or freshness update;
  conflicting event ID reuse fails closed. Cap at 64 unique fixtures per
  instance with no eviction; revoke/expiry clears in-memory state. Already
  returned synthetic receipts are outside this instance's control.
- The synthetic heartbeat projects local acceptance freshness only, returning
  unknown/current/stale. It does not attest to provider health or a physical
  Heartbeat or Witness delivery.

No network, transport registration, OAuth, subscriptions, persistent store,
real YouTube data, player changes, engagement actions, publishing or
residence/canonical authority mutations. No dependencies, license changes,
private kernel, cryptographic implementation or keys are included.

## Verification and next start

Run the repository-native focused checks from a clean checkout:

```sh
bun test tests/youtube-spine-bridge.test.ts tests/observation-freshness.test.ts
bun run test:residence-phase
bun run check
```

Seed verification on 2026-12-16: extracted the public contract dependencies
and existing freshness test at base
`347cac93085fa97d6b442fa362c07c3e324b6e06`; tested the proposed source and
new regression suite with TypeScript 5.9.3, Vitest 4.1.12, Node 24.24.0.
Typecheck passed; 14/14 focused tests passed. The initial test run failed
because the implementation was not yet present. These are local subset
results, not full Bun, pinned-toolchain, CI, provider or deployment proof.
No live request was made.

A separate reviewed slice is required for a real, consent-bound adapter:
official channel notifications (Atom delivery and verification), scoped
authorization, authenticated callback routing, provider data retention and
deletion, and quota/compliance. Keep provider payloads outside durable Witness
records; review the exact retention requirements before retaining even
derived data. Do not register a callback or request credentials in v0.1.

Official references:
- https://developers.google.com/youtube/data/guides/push_notifications
- https://developers.google.com/youtube/terms/developer-policies
- https://developers.google.com/youtube/terms/api-services-terms-of-service-apac

Rollback: discard the draft branch; no runtime or canonical state changes.
Existing repository legal notice remains unchanged.
