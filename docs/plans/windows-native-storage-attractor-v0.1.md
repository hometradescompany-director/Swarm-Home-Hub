# Windows native storage attractor — v0.1 feeder plan
Status: proposed; bounded v0.1 implementation is present in `native/storage/`;
physical media remains excluded from implementation and runtime activation.
Date: 2026-12-08 AEST.

## Intent
Give Swarm physical nodes a portable, inspectable storage layout dedicated to agent workloads, caches, evidence and continuity. Atlas owns canonical identity and governance; Swarm owns node-local execution and storage. Do not introduce a parallel canonical registry. Partition format means a versioned logical layout profile atop standard GPT and supported Windows filesystems, not a replacement boot format or proprietary filesystem. A custom filesystem/driver is explicitly deferred.

## Native shape
C#/.NET 8 baseline to match observed notebook runtime; evaluate newer supported SDKs separately. Build a pure library, CLI and optional local worker using existing repository conventions. Use Windows Storage Management interfaces for read-only inventory, and a virtual-disk adapter for later disposable VHDX experiments. Separate discovery, plan, validation, simulation and receipt generation. No kernel driver, administrative service installation, physical disk writes, formatting, mounting, volume resize or automatic execution in v0.1. On ambiguous platform or device identity, refuse rather than guess. No shell interpolation or arbitrary commands.

Proposed package layout (adapt to existing conventions): Storage.Contracts, Storage.Planner, Storage.Windows, Storage.Simulator, Storage.Cli, Storage.Tests. First perform discovery of existing physical-node contracts, SDK pins, CI, naming and licensing; extend rather than duplicate. Do not alter dependencies or existing runtime without a separate justified diff.

## Attractor and variable integers
All defaults are provisional design parameters, not deployed values. Use checked integer arithmetic and explicit units; JSON interoperable large byte values use decimal strings. 
| Parameter | Initial value / range | Meaning |
|---|---|---|
| schema_version | 1 | versioned layout contract |
| capacity_bytes | observed unsigned 64-bit | usable media geometry, exact |
| logical_sector_bytes | observed 512 or 4096; otherwise unsupported | physical planning constraint |
| alignment_bytes | 1048576, configurable multiple of sector size | proposed alignment |
| headroom_percent | 15, range 10–30 | reserved unallocated capacity in simulated profile |
| minimum_free_bytes | configurable policy | fail closed if insufficient |
| cache_quota_percent | 25, range 0–50 | expendable cache allocation |
| evidence_quota_percent | 20, range 5–60 | protected logical evidence allocation |
| workload_quota_percent | remainder, nonnegative | node-local workspace allocation |
| poll_interval_seconds | 60, range 15–3600 | inventory observation cadence |
| pipe_max_frame_bytes | 65536 | cap for local structured messages |
| operation_timeout_seconds | 30, range 5–120 | bounded observation/simulation |
| max_inflight | 1, range 1–4 | bounded concurrency, no overlapping plans |
| retention_days | policy-defined | evidence lifecycle, no automatic deletion |

Validate percentages and minimums together, reject overflow, overlap, insufficient geometry, stale snapshots, unknown sectors, duplicate identities and impossible alignment. Prefer directories/quotas inside disposable virtual storage to partition proliferation; compare separate partitions only as an experimental profile. Evidence and canonical records must never be silently evicted. Cache is rebuildable; eviction is deferred.

## Native pipe and periodic worker
Interpret request for NET/M6 native piped periodical as a .NET local named-pipe service boundary plus periodic observation. M6 is an unresolved project term: do not invent its implementation or claim compatibility. Discover any existing M6 references and document them. Use NamedPipeServerStream/NamedPipeClientStream with local-only access, explicit caller authorization and bounded length-prefixed versioned JSON, correlation ID, cancellation and timeout. Allow only inventory/status/validate/simulate verbs. No privileged command execution, arbitrary paths, remote pipe access or mutation verbs. PeriodicTimer or existing scheduler, single-flight polling, cancellation, bounded backoff, monotonic elapsed time, no timers in the core planner. Default worker disabled; CLI runs on demand. No background service auto-start. Observe-only events are opt-in to existing Swarm/Atlas transport; no credentials in payloads or logs.

## Domain contract
Snapshot includes opaque node and disk identity, geometry, observed time, source/version and capability classification; avoid serial numbers and raw paths in exported receipts. LayoutPlan includes snapshot digest, schema version, policy version, proposed extents, allocation rationale, refusals and warnings. Receipt includes plan digest, source revision, verification state, uncertainty, and explicit simulated=true. Use canonical serialization with SHA-256 as baseline interoperable digest, algorithm-labelled; discover existing integrity conventions before adding other algorithms. Digest is not authorization. Local data is not canonical Atlas truth. No automatic promotion; reuse existing evidence interfaces, with transport disabled until separately approved.

## Coding sessions / slices
A — contract and deterministic planner: inventory existing package conventions; fixtures for 512e/4Kn, empty, insufficient space, protected flags, huge capacities, invalid arithmetic; property tests for alignment, disjoint intervals, bounds, deterministic output. Planner only, no Windows device access.
B — Windows adapter and local CLI: read-only inventory via documented supported interfaces; mock adapter on non-Windows; no raw disk handles with write access; stable typed refusals for permissions, unsupported devices, removable/system/boot/recovery/unknown media. Default no admin requirement.
C — named pipe and periodic observer: integrate existing worker if present, identity checks, frame limits, cancellation, malformed messages, reconnect and shutdown tests. No mutation or auto-start.
D — isolated simulator: file-backed synthetic geometry, deterministic plan replay, fixture corruption and interrupted write tests confined to designated temporary test files. Real VHDX attach/create is deferred to a separately reviewed lab slice. Test simulator cannot access any real disk or volume.
E — continuity integration: map typed events/receipts to existing Swarm/Atlas contracts; local only by default; prove no duplicate canonical ownership, no secret exposure, no network requirement. Document policy gates, provenance and rollback (discard test artifacts only).
F — future lab proposal, not execution: disposable VHDX in isolated VM, explicit target allowlist, verified backup/export, independent review, no system/boot/recovery disk. Any actual storage changes require separate target-specific authorization and recovery plan; physical partitioning remains out of scope.

## Slice implementation boundary

- A-E are implemented by the `native/storage/` projects and the pure TypeScript
  continuity projection. The native test executable covers planner,
  read-only-adapter, pipe, observer and isolated-simulator boundaries.
- F remains documentation only in
  `windows-native-storage-future-lab.md`; no VHDX, VM, attachment, formatting
  or physical-disk implementation is present.
- `docs/WINDOWS_STORAGE.md` is the published interoperability boundary.
- No M6 reference was found outside this feeder plan. The executable reports
  M6 compatibility as undefined and does not claim it.

## Acceptance
Windows and non-Windows core tests, native Windows CI for adapter where available; report actual tests, failures and skipped paths separately. No host disk changes in tests. Golden receipts validate schema and canonical digest. Deny all unrecognized verbs and stale/mismatched snapshots. Verify operation limits, cancellation, permission refusal, no external networking and no secrets. Review dependency licenses and existing repository license before packaging; no unsolicited relicensing. Keep draft PR unmerged until review and CI. No release claims, production activation, or modification of boot records.

## References
- Microsoft Windows and GPT FAQ: https://learn.microsoft.com/en-us/windows-hardware/manufacture/desktop/windows-and-gpt-faq
- Microsoft Windows IPC: https://learn.microsoft.com/en-us/windows/apps/develop/communication/interprocess-communication
- Microsoft GPT command cautions: https://learn.microsoft.com/en-ca/windows-server/administration/windows-commands/gpt

## Open decisions
M6 meaning; target node runtime/version; existing storage policy and licensing; GPT-compatible profile vs logical quotas; eventual virtual-disk test environment; authorized retention and capacity budgets. Resolve with evidence, not assumptions.