# Atman — local magnetic observation seed (v1)

Atman is an optional device observation adapter, not canonical identity, a human-state model, a medical device, or a claim about consciousness. It observes only an explicitly consented environmental magnetic vector in the phone's device coordinate frame: X, Y, Z in microtesla and T as a UTC timestamp. T is time, not a fourth magnetic component. Rotation, nearby electronics and calibration affect readings; no inferred personal state or geographic field map is supported.

## Implemented boundary
- `src/integrations/device/atman-local-witness.ts` accepts bounded untrusted sample batches from an authenticated local caller under an active, matching session grant.
- Existing `createProvenanceReceipt` and `projectExternalObservation` provide the canonical receipt shape and source-record standing. Content hashes bind device, node, session, sequence, units, frame, timestamp and vector; hashes are not signatures or independent verification.
- `projectObservationFreshness` provides observation heartbeat (current/stale); `projectAuditTimeline` and `projectContinuityGapCandidates` provide continuity across batches using a trusted previous cursor. This does not alter residence heartbeat, handoff authority or the event journal.
- Receipt output excludes raw vectors; a local caller may retain validated raw readings only in separately consented, bounded, encrypted-at-rest local storage. No storage, transport, phone sensor access, background collection or cloud export is implemented here.

## Next slice: actual phone → node
1. Extend the offline Android companion only after separate review: a foreground-only, visibly active, user-started/stopped magnetometer session. If hardware is missing or readings unavailable, record typed absence, never synthesize data as measured. Preserve calibration quality and clock uncertainty in a separately reviewed schema.
2. Pair to one local node using the existing device identity and credential boundary. Authenticate the endpoint and device; no public listener, forwarding, location, stable hardware IDs or telemetry upload. Do not reuse an inventory grant as sensor consent.
3. Node loads active consent and last committed cursor from local custody, checks a trusted local clock, invokes the adapter, rechecks revocation and atomically commits receipts/cursor with replay protection. A restart must not reset the cursor. Expiry or withdrawal stops ingestion; retention and deletion must be user-controlled. No session grant or cursor from untrusted payloads.
4. Resolve the actual physical-node Heartbeat contract and link its independently verified receipt to the local observation session. Keep liveness, magnetic measurements and authority distinct. No automatic handoff or Atlas write.
5. Verify on a selected phone and node with explicit opt-in, sensor unavailable, rotated device, expired/revoked consent, offline reconnect, duplicate/conflict, clock skew, storage deletion, and no egress. Use synthetic fixtures until then.

## Evidence
Focused TypeScript strict compilation and four synthetic Vitest tests exercise the adapter on a downloaded dependency slice from Swarm Home Hub commit 347cac93085fa97d6b442fa362c07c3e324b6e06. Tooling available locally: TypeScript 5.9.3 and Vitest 4.1.12 (not the repository-pinned versions). Full repository Bun checks, Android sensor, transport and live node tests are not run. No production data or private repository source used. Rollback: revert the isolated seed files; no migration or deployment.
