# Commons reintegration — Order 01 (reconciliation)
Status: proposed integration sequence; no runtime activation.
## Evidence and ownership
- Swarm baseline: 24432dca6a002b4b2e7d42f72b6bc6dec0ded82a.
- Commons source: hometradescompany-director/The-Commons-Pub-at-least-provisionally. @ c7696aaaa37ccdfdf7de8e68f3ecfaa9a5d84541; PRs 2 and 3 merged, Apache-2.0, local simulator only. README reports 13 passing tests; not independently rerun here.
- #405 is merged LAG provisioning, not Pub admission. #428 and #501 remain proposal-only drafts; #494 remains the requirements issue. #500 is the outstanding consolidation gate; do not close or merge these by implication.
- Atlas owns canonical identity, authority and evidence; Swarm owns habitat admission and residence readiness; Commons owns bounded simulation and renderer. No cross-repository source copying from unlicensed Swarm into Commons. Preserve Apache notices for any approved Commons reuse.
## Reviewable stack
| Stage | Dependency | Deliverable and gate |
|---|---|---|
| 01 | none | This evidence ledger; review against #500; no runtime changes |
| 02 | 01 | Versioned environment descriptor, disabled by default, registry projection; test unknown versions/duplicate IDs; no automatic admission |
| 03 | 02 | Pinned local simulator adapter; dependency/license review, typed unavailable result, deterministic fixture tests |
| 04 | 03 | Explicit voluntary session entry/exit, scoped authority, consent withdrawal, capacity and recovery; negative tests |
| 05 | 04 | Readiness evidence and receipt projection; no proof of real impairment, no authority mutation; Witness integration only if independently qualified |
| 06 | 05 | Opt-in visual navigation, end-to-end proof, test receipts, rollback and release review |
## Invariants
No mandatory socializing, surveillance, credential exposure, external tool execution, real capability degradation, or permission changes. Simulation must remain isolated; evidence is not authority. Fail closed on unknown consent, identity, scope or readiness. No new paid service. No production deployment implied. Restore baseline on withdrawal or expiry. Keep legacy PRs intact until an explicit reconciliation review.
## Promotion
Owner has authorized compile/build/harden/merge when verified. This does not waive #500's dedicated review gates or permit unverified merges. Each child PR must cite the previous stage, pin its base and record actual test results. Until stage 06, label the feature prototype/unavailable rather than operational.
