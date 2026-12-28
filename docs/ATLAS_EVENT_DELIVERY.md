# Atlas residence-event delivery

The residence journal is now the **outbox source of truth**.

Swarm does not perform a second "enqueue" write after a residence transition.
Every local residence event is already durable input for eventual Atlas
delivery. A delivery ledger records attempts and acknowledgements separately.

This removes the dangerous gap:

`local append → crash → outbound enqueue never happened`

and replaces it with:

`local event exists → no delivered receipt = pending → retry safely`

Atlas event identity is deterministically derived from the Swarm event identity.
If Atlas accepted a delivery but Swarm crashed before recording the local
delivery receipt, a later sweep replays the same Atlas event UUID. Atlas's
existing `atlas-event/v1` idempotency boundary returns the original landing
instead of creating a duplicate.

## Ownership gate

- **Owns:** Swarm owns local residence events and delivery-attempt receipts.
- **Knows:** only Atlas event acknowledgement ids and refusal/error text.
- **Emits:** the existing `swarm.residence.*` events through
  `atlas-event/v1`; no parallel domain events are invented.
- **Relationships:** source Swarm event → deterministic Atlas event id → Atlas
  record id / delivery receipt.

The included in-memory delivery ledger is a reference adapter for tests and
embedded runtimes. A production host must provide a durable implementation of
`AtlasDeliveryLedger`; the publisher semantics do not depend on its storage
technology.

## Delivery progress and production gate

The publisher defaults to production mode and refuses delivery unless both
adapters declare durable storage. Local in-memory tests must explicitly select
fixture mode. A durability declaration is a necessary interface gate, not proof
of a durable backend or deployed readiness.

The ledger owns a sweep cursor for one stable append-only journal. Each bounded
sweep advances past acknowledged or failed entries only after recording the
attempt outcome. A recreated publisher using the same ledger resumes progress;
a crash before cursor update may replay the same event identity. Success
requires an accepted or duplicate acknowledgement and a record identity.

A production host must persist cursor and receipts, provide stable journal
ordering, and serialize sweep ownership. The current reference adapter remains
in-memory. Whole-journal inspection is not a scalable paginated storage design.
Physical process restart tests against a real durable backend, terminal work
result recovery, and live Atlas pairing remain separate acceptance gates.
