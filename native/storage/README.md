# Swarm storage native subsystem

This directory contains the bounded .NET 8 implementation seeded by
`docs/plans/windows-native-storage-attractor-v0.1.md`. It is an isolated local
planning and observation subsystem. It is not storage-management software and
is not connected to the physical write path.

## Build and test

```sh
dotnet restore native/storage/Swarm.Storage.sln
dotnet build native/storage/Swarm.Storage.sln --configuration Release --no-restore
dotnet run --project native/storage/Swarm.Storage.Tests/Swarm.Storage.Tests.csproj --configuration Release --no-build
dotnet run --project native/storage/Swarm.Storage.Cli/Swarm.Storage.Cli.csproj --configuration Release -- simulate
```

The test executable is dependency-free and reports each test and the total
passed/failed count. The normal test suite never calls `Get-Disk`, opens a raw
disk handle, mounts a volume, creates a VHDX, or changes physical storage.

Native Windows inventory can be run separately:

```powershell
dotnet run --project native/storage/Swarm.Storage.Cli/Swarm.Storage.Cli.csproj --configuration Release -- inventory --source windows
```

That command invokes a fixed read-only Windows Storage Management query. It
hashes node and disk identity before producing a snapshot, excludes raw paths
and serial fields, and classifies protected media for planner refusal. It does
not request elevation or open a writable handle. Failure to establish platform
or device identity is a typed refusal.

The mock inventory, simulator, receipt generator, explicit pipe server, and
explicit periodic observer are on-demand commands:

```sh
Swarm.Storage.Cli inventory --source mock
Swarm.Storage.Cli simulate
Swarm.Storage.Cli receipt
Swarm.Storage.Cli serve --source mock
Swarm.Storage.Cli observe --source mock
```

Nothing starts `serve` or `observe` during build, install, test, or application
startup. `observe` emits only to the local process output and has no network
sink. `serve` creates the same-user-only `swarm-home-storage-v1` named pipe and
does not start the observer.

## Projects and authority

| Project | Boundary |
| --- | --- |
| `Swarm.Storage.Contracts` | Versioned wire records, strict JSON, canonical serialization, SHA-256 and continuity receipt generation |
| `Swarm.Storage.Planner` | Pure checked-integer planning; no timers, files, devices or network |
| `Swarm.Storage.Windows` | Fixed-command read-only `Get-Disk` / `Get-Partition` adapter and non-Windows mock adapter |
| `Swarm.Storage.Observer` | 64 KiB named-pipe protocol and disabled-by-default single-flight periodic observer |
| `Swarm.Storage.Simulator` | Class-created temporary file workspace for synthetic virtual geometry only |
| `Swarm.Storage.Cli` | Explicit, on-demand inspection and simulation entry point |
| `Swarm.Storage.Tests` | Cross-platform self-contained regression and safety tests |

Atlas remains the external identity and authority boundary. This subsystem owns
neither canonical node identity nor disk authority. It produces local planning
evidence and an opaque provenance receipt. A plan digest is not authorization.

## Interoperability

Unsigned byte counts are JSON decimal strings. Canonical JSON uses recursively
sorted object keys, compact UTF-8 and stable array order. Digests use the
`sha256:<64 lowercase hexadecimal>` form.

The TypeScript bridge at
`src/integrations/storage/continuity-receipt.ts` accepts only
`SwarmHomeStorageContinuityReceipt/v1`, rejects authority/path fields, and maps
the result to the existing `ProvenanceReceipt` shape. It has no fetcher, event
sink, persistence API, credential field, or network dependency.

No existing M6 implementation or contract was found in the repository. M6 is
reported as `not_defined`; no compatibility is claimed.

## Safety and licensing

v0.1 excludes raw disk handles, writes, formatting, mounting, volume resize,
partition creation, boot changes, kernel drivers, privileged service
installation, automatic activation, and VHDX attachment/creation. Slice F is a
proposal for a later isolated virtual lab, not executable functionality.

The repository's `LEGAL.md` remains controlling: no open-source license has
been granted. This subsystem adds no NuGet, npm or vendored third-party
dependency and does not relicense any existing work.
