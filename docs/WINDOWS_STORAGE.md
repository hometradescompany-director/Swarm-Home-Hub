# Windows storage interoperability contract

## Boundary

- **Owns:** deterministic logical planning of an already-observed synthetic
  capacity profile and local, simulated continuity receipts.
- **Knows:** opaque node/disk references, bounded geometry, observation time,
  provisional policy, source revision and protected-media classification.
- **Emits:** versioned snapshots, layout plans, inventory/status pipe frames and
  simulated provenance receipts.
- **Does not own:** canonical Atlas identity, residence state, authority,
  physical disk state, partition tables, mounted volumes, credentials or
  retention policy.

The executable subsystem is under `native/storage/`. The TypeScript handoff at
`src/integrations/storage/continuity-receipt.ts` is pure and one-way. It
projects the receipt into the existing `ProvenanceReceipt` type; it does not add
an event type, transport, queue, state store or Atlas authority field.

## Published v1 wire contracts

| Contract | Purpose |
| --- | --- |
| `SwarmHomeStorageSnapshot/v1` | Bounded, opaque read-only geometry observation |
| `SwarmHomeStoragePolicy/v1` | Versioned logical allocation policy |
| `SwarmHomeStorageLayoutPlan/v1` | Deterministic extents, refusal and rationale |
| `SwarmHomeStorageContinuityReceipt/v1` | Simulated provenance receipt |
| `SwarmHomeStoragePipeRequest/v1` | Local named-pipe request |
| `SwarmHomeStoragePipeResponse/v1` | Bounded named-pipe response |
| `SwarmHomeStorageSimulatorManifest/v1` | Temporary synthetic replay artifact |

Every interoperable unsigned byte count is a decimal JSON string. Timestamps
are normalized to UTC. Object keys are recursively sorted before SHA-256
canonical digests are calculated, and arrays retain producer order. A digest
is labelled `sha256:<64 lowercase hex>`; it is content identity, not a
signature or permission.

Snapshots accept only 512- or 4096-byte logical sectors. Alignment must be a
sector multiple. Percent calculations use checked integer arithmetic; no
floating-point conversion is used. The planner rejects protected, removable,
read-only, unknown, stale, future or ambiguous identities. Evidence, workload
and cache extents are disjoint, aligned and bounded by the observed capacity.
Rounding and policy headroom remain unallocated.

The Windows adapter exports only `node:sha256:...` and `disk:sha256:...`.
Machine names, serials, device paths and probe errors are never receipt fields.
`Get-Disk` and `Get-Partition` are invoked through fixed process arguments;
there is no user-supplied script, shell interpolation or privileged command.

## Local pipe

The optional server accepts one same-user connection at a time on
`swarm-home-storage-v1`. Frames are unsigned big-endian length-prefixed JSON,
from 1 through 65,536 bytes. Requests require a UTC correlation-bearing v1
envelope and one of:

- `status`
- `inventory`
- `validate`
- `simulate`

There is no remote-pipe address and no mutation, path, format, mount, execute
or service-management verb. `validate` and `simulate` bind the embedded
snapshot to its supplied digest. Unknown fields, unknown verbs, stale requests,
mismatched snapshots, malformed frames and excessive frames receive typed
refusal responses.

The periodic observer is constructed disabled by default. Explicit CLI
activation is bounded to a 60-second default interval, 30-second operations,
single-flight inventory and exponential backoff. It has no transport by
default. No background service or startup hook is installed.

## Continuity integration

A v1 continuity receipt requires `simulated: true`, an opaque disk source
reference, a plan SHA-256, a source revision, verification state and the three
fixed uncertainty markers:

- `logical_profile_only`
- `physical_device_unmodified`
- `plan_not_authorization`

The TypeScript validator rejects extra authority fields, raw Windows paths,
non-simulated claims, unlabelled digests and unsupported uncertainty. The
native golden fixture is
`native/storage/Swarm.Storage.Tests/fixtures/continuity-receipt-v1.json`.

## M6 and lab status

No M6 term, implementation or contract exists outside PR #534's feeder plan.
The executable response reports `m6_compatibility: "not_defined"`. It makes no
claim of M6 compatibility.

Physical disk writes, formatting, mounting, partition mutation, VHDX
attachment, VHDX creation, real-device simulation, credentialed transport and
automatic promotion remain absent. Any later virtual lab requires the
separate proposal in
`docs/plans/windows-native-storage-future-lab.md`, target-specific
authorization and independent review.

## Licensing

The repository's current `LEGAL.md` notice remains unchanged: public
readability does not grant an open-source license. This implementation adds no
third-party dependency and no new license grant.
