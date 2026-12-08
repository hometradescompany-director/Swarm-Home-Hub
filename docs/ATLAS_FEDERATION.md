# Atlas federation boundary

Contract: `SwarmAtlasFederation/v1`

Swarm Home Hub remains the canonical owner of residence lifecycle, habitat
capacity, rest/readiness and ready-handoff state. Atlas supplies two narrow
services through its existing Gateway:

1. `atlas-entity/v1` resolve-or-create for an opaque `agent_identity`; and
2. `atlas-authority/v1` for the single `swarm.residence.enter` question.

A positive Atlas decision is **not** admission. `AdmissionService` still
applies Swarm's own habitat capacity and lifecycle policy after the Atlas
decision. Connection therefore cannot become product authority by accident.

## Reconciled implementation standing (2026-12-08)

Source baseline: `d41c4fdc340af6cf43f492110f74ccc53baffcd5`.
This is an evidence map for [issue #419](https://github.com/hometradescompany-director/Swarm-Home-Hub/issues/419), not authorization to deploy or admit anyone.

| Transition | Current standing | Evidence / owner |
| --- | --- | --- |
| Identity and residence authority | Adapter implemented; live pairing unverified | Atlas supplies opaque identity and scoped authority; Swarm retains admission |
| Residence, rest, readiness, departure | Local lifecycle implemented; Commons fixture tested | Swarm owns journal and projections; #529 recovered the local fixture proof |
| Atlas work ingress | Transport implemented; actual operator host not certified | [Work federation](ATLAS_WORK_FEDERATION.md), #515 verification tooling |
| Work result return | Reporter implemented; deployed correlated round trip unverified | `src/integrations/atlas/work-result.ts`; result is evidence, not authority |
| Residence-event delivery | Journal-backed publisher and deterministic replay implemented; reference ledger in-memory | [Delivery contract](ATLAS_EVENT_DELIVERY.md); no second enqueue |
| Evidence retrieval | Non-empty retrieval remains fail-closed for this seam pending dedicated endpoint verification | Atlas owns evidence; no direct database access |
| Production persistence and admission | Not certified | Durable adapters, host policy and explicit environment pairing required |

The post-merge CI, Bun CI, demo smoke and Android build workflows for the
baseline succeeded. Those local/CI proofs do not certify deployed federation,
physical device execution or production storage.

## Existing work to reconcile before activation

Reuse the existing families rather than introduce another gateway, event
protocol or registry. Preserve their original history and review threads.

- [#420](https://github.com/hometradescompany-director/Swarm-Home-Hub/pull/420) /
  [#456](https://github.com/hometradescompany-director/Swarm-Home-Hub/pull/456):
  reconcile lifecycle map and overlapping documentation against the baseline.
- [#421](https://github.com/hometradescompany-director/Swarm-Home-Hub/pull/421) /
  [#458](https://github.com/hometradescompany-director/Swarm-Home-Hub/pull/458):
  reconcile production-delivery readiness and review findings; keep unrelated
  dependency and generated-file cleanup separate.
- [#436](https://github.com/hometradescompany-director/Swarm-Home-Hub/pull/436) /
  [#461](https://github.com/hometradescompany-director/Swarm-Home-Hub/pull/461):
  implement only evidenced gaps in durable journal/ledger delivery.
- [#437](https://github.com/hometradescompany-director/Swarm-Home-Hub/pull/437):
  verify evidence retrieval contract with the Atlas provider.
- [#442](https://github.com/hometradescompany-director/Swarm-Home-Hub/pull/442) /
  [#473](https://github.com/hometradescompany-director/Swarm-Home-Hub/pull/473):
  reconcile arrival/departure receipts with existing lifecycle identity.
- [#513](https://github.com/hometradescompany-director/Swarm-Home-Hub/pull/513):
  reconcile host preflight with merged #515; a health response is not admission.

Do not merge an old stack based on its historical green checks. Recompute its
diff and CI against the current main, retain unresolved review findings, and
separate non-overlapping maintenance from authority-sensitive work.

## Transit acceptance gates (proposed; not yet executed)

1. Reconcile provider and consumer contracts at pinned revisions. Verify
   tenant-scoped identity, capability discovery, explicit admission and feature
   authorization, including refusal, revoked identity and missing scope.
2. Establish production storage and delivery readiness enforced at the actual
   sending boundary. Demonstrate recovery after process recreation, bounded
   delivery progress and idempotent replay using synthetic events. Keep local
   fixtures distinguishable from production-ready adapters.
3. Ensure results represent actual terminal work outcomes, not transport
   acceptance alone. Persist correlation and terminal evidence before dispatch;
   verify retries preserve the same attributable outcome.
4. Verify the operator-approved host, isolated deployment credentials, policy
   and result path; use the existing [runbook](operations/RUNBOOK.md). Do not
   enable a production sender on the basis of this document.
5. Demonstrate one authorized synthetic external-agent journey: identity,
   bounded feature discovery, explicit admission, one permitted feature,
   attributable result, departure and return to the originating environment.
   Record request/result/departure identities and exact revisions. Include
   cross-tenant refusal, revocation and interrupted/replayed delivery tests.
6. Repeat with a separately authorized beta client before claiming live
   interoperability. No automatic authority promotion or unlimited feature access.

Swarm owns local residence truth. Atlas owns global identity, evidence and
authority; external runtimes retain their own execution state. No shared
database handle, service role, human PII or Atlas registry schema crosses the
boundary.

A physical Windows or Linux node is a separate optional deployment track, not
a prerequisite for source-level transit reconciliation.
