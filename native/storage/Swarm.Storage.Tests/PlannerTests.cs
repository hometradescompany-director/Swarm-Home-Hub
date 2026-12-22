using Swarm.Storage.Contracts;
using Swarm.Storage.Planner;

namespace Swarm.Storage.Tests;

public static class PlannerTests
{
    private static readonly DateTimeOffset ObservedAt =
        new(2026, 12, 7, 19, 0, 0, TimeSpan.Zero);

    public static IEnumerable<(string Name, Action Test)> All()
    {
        yield return ("planner: 512e alignment and deterministic output", Plans512E);
        yield return ("planner: 4Kn huge geometry without overflow", Plans4KnHugeCapacity);
        yield return ("planner: empty media is refused", RefusesEmptyCapacity);
        yield return ("planner: protected media is refused", RefusesProtectedMedia);
        yield return ("planner: insufficient headroom is refused", RefusesInsufficientFreeSpace);
        yield return ("planner: invalid arithmetic is refused", RefusesInvalidGeometry);
        yield return ("planner: stale and future snapshots are refused", RefusesBadObservationTime);
        yield return ("planner: duplicate identities are refused", RefusesDuplicateIdentities);
        yield return ("planner: extents stay aligned disjoint and bounded", PropertyChecksExtents);
        yield return ("planner: JSON uses decimal byte strings and canonical order", CanonicalJsonIsStable);
        yield return ("planner: oversized opaque refs are refused", RefusesUnsafeIdentity);
    }

    private static void Plans512E()
    {
        StorageSnapshot snapshot = Snapshot(10UL * 1024 * 1024 * 1024, 512);
        StoragePolicy policy = Policy(1_048_576, minimumFreeBytes: 1_073_741_824);
        StoragePlanner planner = new();

        StorageLayoutPlan first = planner.Plan(snapshot, policy, ObservedAt.AddMinutes(1));
        StorageLayoutPlan second = planner.Plan(snapshot, policy, ObservedAt.AddMinutes(1));

        Check.True(first.Accepted, "Expected 512e geometry to be accepted.");
        Check.Equal(
            StorageJson.CanonicalSerialize(first),
            StorageJson.CanonicalSerialize(second),
            "Planner output must be deterministic.");
        AssertPlanInvariant(first, snapshot.CapacityBytes, policy.AlignmentBytes);
        Check.Equal(
            3,
            first.Extents.Count,
            "Evidence, workload and cache extents must be present.");
    }

    private static void Plans4KnHugeCapacity()
    {
        StorageSnapshot snapshot = Snapshot(ulong.MaxValue, 4096);
        StoragePolicy policy = Policy(1_048_576, minimumFreeBytes: 0);

        StorageLayoutPlan plan = new StoragePlanner().Plan(
            snapshot,
            policy,
            ObservedAt.AddMinutes(1));

        Check.True(plan.Accepted, "Huge unsigned geometry must not overflow.");
        AssertPlanInvariant(plan, snapshot.CapacityBytes, policy.AlignmentBytes);
    }

    private static void RefusesEmptyCapacity()
    {
        StorageLayoutPlan plan = new StoragePlanner().Plan(
            Snapshot(0, 512),
            Policy(1_048_576, minimumFreeBytes: 0),
            ObservedAt.AddMinutes(1));

        Check.False(plan.Accepted, "Empty capacity must be refused.");
        Check.True(
            plan.Refusals.Any(item => item.Code == "empty_capacity"),
            "Empty capacity refusal code is required.");
    }

    private static void RefusesProtectedMedia()
    {
        StorageSnapshot baseline = Snapshot(32UL * 1024 * 1024 * 1024, 4096);
        StorageDeviceCapabilities[] protectedStates =
        [
            baseline.Capabilities with { Removable = true },
            baseline.Capabilities with { System = true },
            baseline.Capabilities with { Boot = true },
            baseline.Capabilities with { Recovery = true },
            baseline.Capabilities with { ReadOnly = true },
            baseline.Capabilities with { IdentityKnown = false },
            null!
        ];

        foreach (StorageDeviceCapabilities capabilities in protectedStates)
        {
            StorageLayoutPlan plan = new StoragePlanner().Plan(
                baseline with { Capabilities = capabilities },
                Policy(1_048_576, minimumFreeBytes: 0),
                ObservedAt.AddMinutes(1));
            Check.False(plan.Accepted, "Protected or ambiguous media must be refused.");
        }
    }

    private static void RefusesInsufficientFreeSpace()
    {
        StorageLayoutPlan plan = new StoragePlanner().Plan(
            Snapshot(10UL * 1024 * 1024 * 1024, 512),
            Policy(1_048_576, minimumFreeBytes: 2UL * 1024 * 1024 * 1024),
            ObservedAt.AddMinutes(1));

        Check.False(plan.Accepted, "Minimum-free violation must be refused.");
        Check.True(
            plan.Refusals.Any(item => item.Code == "minimum_free_not_met"),
            "Minimum-free refusal code is required.");
    }

    private static void RefusesInvalidGeometry()
    {
        StorageSnapshot snapshot = Snapshot(8UL * 1024 * 1024 * 1024, 512);
        StorageLayoutPlan invalidSector = new StoragePlanner().Plan(
            snapshot with { LogicalSectorBytes = 520 },
            Policy(1_048_576, minimumFreeBytes: 0),
            ObservedAt.AddMinutes(1));
        StorageLayoutPlan invalidAlignment = new StoragePlanner().Plan(
            snapshot,
            Policy(1_000_000, minimumFreeBytes: 0),
            ObservedAt.AddMinutes(1));
        StorageLayoutPlan invalidQuota = new StoragePlanner().Plan(
            snapshot,
            Policy(
                1_048_576,
                minimumFreeBytes: 0,
                cacheQuotaPercent: 50,
                evidenceQuotaPercent: 51),
            ObservedAt.AddMinutes(1));

        Check.False(invalidSector.Accepted, "Unknown sector size must be refused.");
        Check.False(invalidAlignment.Accepted, "Unaligned geometry must be refused.");
        Check.False(invalidQuota.Accepted, "Impossible quota sum must be refused.");
    }

    private static void RefusesBadObservationTime()
    {
        StorageSnapshot snapshot = Snapshot(8UL * 1024 * 1024 * 1024, 4096);
        StoragePlanner planner = new();
        StoragePolicy policy = Policy(1_048_576, minimumFreeBytes: 0) with
        {
            MaxSnapshotAgeSeconds = 60
        };

        Check.False(
            planner.Plan(snapshot, policy, ObservedAt.AddMinutes(2)).Accepted,
            "Stale snapshots must be refused.");
        Check.False(
            planner.Plan(snapshot, policy, ObservedAt.AddMinutes(-1)).Accepted,
            "Future snapshots outside tolerance must be refused.");
    }

    private static void RefusesDuplicateIdentities()
    {
        StorageSnapshot first = Snapshot(8UL * 1024 * 1024 * 1024, 512);
        StorageSnapshot second = first with { DiskRef = "disk:opaque:2" };
        IReadOnlyList<StorageRefusal> duplicates =
            StoragePlanner.ValidateUniqueSnapshots([first, second, first]);

        Check.True(
            duplicates.Any(item => item.Code == "duplicate_device_identity"),
            "Duplicate node and disk identity pairs must be reported.");
        Check.Equal(
            1,
            duplicates.Count,
            "Distinct disks on one node must remain valid.");
    }

    private static void PropertyChecksExtents()
    {
        ulong[] capacities =
        [
            32UL * 1_048_576,
            1UL * 1024 * 1024 * 1024,
            2UL * 1024 * 1024 * 1024,
            1UL * 1024 * 1024 * 1024 * 1024,
            ulong.MaxValue
        ];
        uint[] sectors = [512, 4096];
        foreach (uint sector in sectors)
        {
            foreach (ulong capacity in capacities)
            {
                StorageSnapshot snapshot = Snapshot(capacity, sector);
                StorageLayoutPlan plan = new StoragePlanner().Plan(
                    snapshot,
                    Policy(1_048_576, minimumFreeBytes: 0),
                    ObservedAt.AddMinutes(1));
                if (!plan.Accepted)
                {
                    continue;
                }

                AssertPlanInvariant(plan, capacity, 1_048_576);
            }
        }
    }

    private static void CanonicalJsonIsStable()
    {
        StorageSnapshot snapshot = Snapshot(17_592_186_044_416UL, 4096);
        string canonical = StorageJson.CanonicalSerialize(snapshot);
        string again = StorageJson.CanonicalSerialize(
            StorageJson.Deserialize<StorageSnapshot>(StorageJson.Serialize(snapshot)));

        Check.Equal(canonical, again, "Canonical JSON must survive serialization.");
        Check.True(
            canonical.Contains("\"capacity_bytes\":\"17592186044416\"", StringComparison.Ordinal),
            "Large byte values must be JSON decimal strings.");
        Check.True(
            canonical.IndexOf("\"capacity_bytes\"", StringComparison.Ordinal) <
            canonical.IndexOf("\"disk_ref\"", StringComparison.Ordinal),
            "Canonical object keys must be ordinally sorted.");
        Check.True(
            StorageDigest.IsSha256(StorageDigest.Sha256(snapshot)),
            "Digest must be algorithm-labelled SHA-256.");
    }

    private static void RefusesUnsafeIdentity()
    {
        StorageSnapshot snapshot = Snapshot(8UL * 1024 * 1024 * 1024, 512);
        StorageSnapshot unsafeSnapshot = snapshot with
        {
            DiskRef = @"\\\\.\\PhysicalDrive0"
        };
        StorageLayoutPlan plan = new StoragePlanner().Plan(
            unsafeSnapshot,
            Policy(1_048_576, minimumFreeBytes: 0),
            ObservedAt.AddMinutes(1));

        Check.False(plan.Accepted, "Raw disk paths must not cross the receipt boundary.");
    }

    private static StorageSnapshot Snapshot(ulong capacityBytes, uint sectorBytes) =>
        new(
            StorageContractNames.Snapshot,
            "node:sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
            "disk:sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
            capacityBytes,
            sectorBytes,
            ObservedAt,
            "storage.fixture",
            "0.1.0",
            StorageMediaKind.Fixed,
            new(
                IdentityKnown: true,
                Removable: false,
                System: false,
                Boot: false,
                Recovery: false,
                ReadOnly: false));

    private static StoragePolicy Policy(
        ulong alignment,
        ulong minimumFreeBytes,
        int cacheQuotaPercent = 25,
        int evidenceQuotaPercent = 20) =>
        new(
            StorageContractNames.Policy,
            SchemaVersion: 1,
            PolicyVersion: 1,
            AlignmentBytes: alignment,
            HeadroomPercent: 15,
            CacheQuotaPercent: cacheQuotaPercent,
            EvidenceQuotaPercent: evidenceQuotaPercent,
            MinimumFreeBytes: minimumFreeBytes,
            MaxSnapshotAgeSeconds: 300);

    private static void AssertPlanInvariant(
        StorageLayoutPlan plan,
        ulong capacity,
        ulong alignment)
    {
        ulong end = 0;
        foreach (StorageExtent extent in plan.Extents)
        {
            Check.Equal(end, extent.StartBytes, "Extents must remain contiguous and disjoint.");
            Check.Equal(0UL, extent.StartBytes % alignment, "Extent start must be aligned.");
            Check.Equal(0UL, extent.LengthBytes % alignment, "Extent length must be aligned.");
            end = checked(end + extent.LengthBytes);
            Check.True(end <= capacity, "Extents must remain inside observed capacity.");
        }

        Check.Equal(end, plan.AllocatedBytes, "Allocated total must equal extents.");
        Check.Equal(capacity - end, plan.ReservedBytes, "Reserved total must be exact.");
    }
}
