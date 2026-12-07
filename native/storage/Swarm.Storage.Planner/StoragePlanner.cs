using System.Numerics;
using Swarm.Storage.Contracts;

namespace Swarm.Storage.Planner;

public sealed class StoragePlanner
{
    private static readonly TimeSpan FutureTolerance = TimeSpan.FromSeconds(5);

    public StorageLayoutPlan Plan(
        StorageSnapshot snapshot,
        StoragePolicy policy,
        DateTimeOffset evaluatedAt)
    {
        ArgumentNullException.ThrowIfNull(snapshot);
        ArgumentNullException.ThrowIfNull(policy);
        DateTimeOffset evaluatedUtc = evaluatedAt.ToUniversalTime();
        string snapshotDigest = StorageDigest.Sha256(snapshot);
        List<StorageRefusal> refusals =
            [.. StorageValidation.ValidateSnapshot(snapshot), .. StorageValidation.ValidatePolicy(policy)];

        if (snapshot.ObservedAt > evaluatedUtc.Add(FutureTolerance))
        {
            refusals.Add(new(
                "snapshot_observed_in_future",
                "Snapshot observation time is later than the planning clock."));
        }
        else if (
            evaluatedUtc - snapshot.ObservedAt >
            TimeSpan.FromSeconds(policy.MaxSnapshotAgeSeconds))
        {
            refusals.Add(new(
                "snapshot_stale",
                "Snapshot exceeds the policy maximum age."));
        }

        if (
            policy.AlignmentBytes > 0 &&
            snapshot.LogicalSectorBytes is (512 or 4096) &&
            policy.AlignmentBytes % snapshot.LogicalSectorBytes != 0)
        {
            refusals.Add(new(
                "alignment_not_sector_multiple",
                "Alignment must be an exact multiple of the logical sector size."));
        }

        if (refusals.Count > 0)
        {
            return Refused(snapshotDigest, policy, evaluatedUtc, refusals);
        }

        ulong headroomTarget = PercentOf(snapshot.CapacityBytes, policy.HeadroomPercent);
        if (headroomTarget < policy.MinimumFreeBytes)
        {
            refusals.Add(new(
                "minimum_free_not_met",
                "Percentage headroom is smaller than the configured minimum free bytes."));
            return Refused(snapshotDigest, policy, evaluatedUtc, refusals);
        }

        if (headroomTarget == 0)
        {
            refusals.Add(new(
                "headroom_too_small",
                "Capacity cannot represent the configured headroom."));
            return Refused(snapshotDigest, policy, evaluatedUtc, refusals);
        }

        ulong allocationBudget = snapshot.CapacityBytes - headroomTarget;
        if (policy.AlignmentBytes > allocationBudget)
        {
            refusals.Add(new(
                "allocation_budget_too_small",
                "Capacity cannot contain one aligned allocation."));
            return Refused(snapshotDigest, policy, evaluatedUtc, refusals);
        }

        ulong evidenceRaw = PercentOf(allocationBudget, policy.EvidenceQuotaPercent);
        ulong cacheRaw = PercentOf(allocationBudget, policy.CacheQuotaPercent);
        ulong workloadRaw = checked(allocationBudget - evidenceRaw - cacheRaw);
        ulong evidence = AlignDown(evidenceRaw, policy.AlignmentBytes);
        ulong cache = AlignDown(cacheRaw, policy.AlignmentBytes);
        ulong workload = AlignDown(workloadRaw, policy.AlignmentBytes);

        if (
            policy.EvidenceQuotaPercent > 0 &&
            (evidenceRaw > 0 && evidence == 0))
        {
            refusals.Add(new(
                "evidence_allocation_too_small",
                "Evidence quota cannot be represented at the requested alignment."));
        }

        if (
            policy.CacheQuotaPercent > 0 &&
            (cacheRaw > 0 && cache == 0))
        {
            refusals.Add(new(
                "cache_allocation_too_small",
                "Cache quota cannot be represented at the requested alignment."));
        }

        if (workloadRaw > 0 && workload == 0)
        {
            refusals.Add(new(
                "workload_allocation_too_small",
                "Workload quota cannot be represented at the requested alignment."));
        }

        if (refusals.Count > 0)
        {
            return Refused(snapshotDigest, policy, evaluatedUtc, refusals);
        }

        List<StorageExtent> extents = [];
        ulong cursor = 0;
        AddExtent(extents, ref cursor, StorageExtentRole.Evidence, evidence);
        AddExtent(extents, ref cursor, StorageExtentRole.Workload, workload);
        AddExtent(extents, ref cursor, StorageExtentRole.Cache, cache);

        ulong reserved = snapshot.CapacityBytes - cursor;
        if (reserved < policy.MinimumFreeBytes)
        {
            return Refused(
                snapshotDigest,
                policy,
                evaluatedUtc,
                [new(
                    "minimum_free_not_met_after_alignment",
                    "Aligned allocations do not preserve the configured minimum free bytes.")]);
        }

        return new StorageLayoutPlan(
            StorageContractNames.LayoutPlan,
            Accepted: true,
            SchemaVersion: policy.SchemaVersion,
            PolicyVersion: policy.PolicyVersion,
            SnapshotDigest: snapshotDigest,
            EvaluatedAt: evaluatedUtc,
            Extents: extents,
            AllocatedBytes: cursor,
            ReservedBytes: reserved,
            Rationale:
            [
                "protected evidence is allocated before workload and expendable cache",
                "quota percentages apply to capacity after percentage headroom",
                "all starts and lengths are aligned; rounding remains reserved"
            ],
            Refusals: [],
            Warnings: []);
    }

    public static IReadOnlyList<StorageRefusal> ValidateUniqueSnapshots(
        IEnumerable<StorageSnapshot> snapshots)
    {
        List<StorageRefusal> refusals = [];
        HashSet<string> devices = new(StringComparer.Ordinal);
        foreach (StorageSnapshot snapshot in snapshots)
        {
            string deviceIdentity = snapshot.NodeRef + "\n" + snapshot.DiskRef;
            if (!devices.Add(deviceIdentity))
            {
                refusals.Add(new(
                    "duplicate_device_identity",
                    "A node and disk identity pair appeared more than once in the inventory."));
            }
        }

        return refusals;
    }

    private static StorageLayoutPlan Refused(
        string snapshotDigest,
        StoragePolicy policy,
        DateTimeOffset evaluatedAt,
        IReadOnlyList<StorageRefusal> refusals) =>
        new(
            StorageContractNames.LayoutPlan,
            Accepted: false,
            SchemaVersion: policy.SchemaVersion,
            PolicyVersion: policy.PolicyVersion,
            SnapshotDigest: snapshotDigest,
            EvaluatedAt: evaluatedAt,
            Extents: [],
            AllocatedBytes: 0,
            ReservedBytes: 0,
            Rationale: [],
            Refusals: refusals,
            Warnings: []);

    private static ulong PercentOf(ulong value, int percent)
    {
        BigInteger result =
            (new BigInteger(value) * percent) / new BigInteger(100);
        return checked((ulong)result);
    }

    private static ulong AlignDown(ulong value, ulong alignment) =>
        value / alignment * alignment;

    private static void AddExtent(
        ICollection<StorageExtent> extents,
        ref ulong cursor,
        StorageExtentRole role,
        ulong length)
    {
        if (length == 0)
        {
            return;
        }

        extents.Add(new(role, cursor, length));
        cursor = checked(cursor + length);
    }
}
