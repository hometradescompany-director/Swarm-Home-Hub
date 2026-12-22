using Swarm.Storage.Contracts;
using Swarm.Storage.Planner;

namespace Swarm.Storage.Tests;

public static class ContinuityTests
{
    private static readonly DateTimeOffset Now =
        new(2026, 12, 7, 21, 0, 0, TimeSpan.Zero);

    public static IEnumerable<(string Name, Action Test)> All()
    {
        yield return ("continuity: receipt binds source and plan digest", BindsReceipt);
        yield return ("continuity: source mismatch is refused", RejectsMismatchedSource);
        yield return ("continuity: v0.1 cannot claim a physical result", RequiresSimulation);
        yield return ("continuity: unportable source revision is refused", RejectsUnsafeRevision);
    }

    private static void BindsReceipt()
    {
        StorageSnapshot snapshot = Snapshot();
        StorageLayoutPlan plan = new StoragePlanner().Plan(
            snapshot,
            Policy(),
            Now.AddMinutes(1));
        StorageContinuityReceipt receipt =
            StorageContinuityReceiptFactory.Create(
                "receipt:storage:simulation:1",
                snapshot,
                plan,
                Now.AddMinutes(1));

        Check.True(
            StorageDigest.IsSha256(receipt.PlanDigest),
            "Continuity receipt must carry an algorithm-labelled plan digest.");
        Check.Equal(
            snapshot.DiskRef,
            receipt.SourceRef,
            "Receipt source must remain the opaque disk reference.");
        Check.Equal(
            "plan_validated",
            receipt.VerificationState,
            "Accepted plan must be recorded as validated.");
        string wire = StorageJson.CanonicalSerialize(receipt);
        Check.False(
            wire.Contains("authority", StringComparison.Ordinal),
            "Planning evidence must not acquire authority.");
        Check.False(
            wire.Contains("PRIVATE", StringComparison.Ordinal),
            "Continuity output must not include private source material.");
        Check.True(receipt.Simulated, "v0.1 evidence must be explicitly simulated.");
        string golden = File.ReadAllText(
            Path.Combine(
                AppContext.BaseDirectory,
                "fixtures",
                "continuity-receipt-v1.json")).TrimEnd();
        Check.Equal(
            golden,
            wire,
            "Continuity wire contract and canonical digest must match the golden receipt.");
    }

    private static void RejectsMismatchedSource()
    {
        StorageSnapshot source = Snapshot();
        StorageLayoutPlan plan = new StoragePlanner().Plan(
            source,
            Policy(),
            Now.AddMinutes(1));

        Check.Throws<ArgumentException>(
            () => StorageContinuityReceiptFactory.Create(
                "receipt:storage:simulation:2",
                source with { DiskRef = "disk:fixture:other" },
                plan,
                Now.AddMinutes(1)),
            "A receipt must not bind a plan to a different source snapshot.");
    }

    private static void RequiresSimulation()
    {
        StorageSnapshot snapshot = Snapshot();
        StorageLayoutPlan plan = new StoragePlanner().Plan(
            snapshot,
            Policy(),
            Now.AddMinutes(1));
        Check.Throws<ArgumentException>(
            () => StorageContinuityReceiptFactory.Create(
                "receipt:storage:simulation:3",
                snapshot,
                plan,
                Now.AddMinutes(1),
                simulated: false),
            "v0.1 receipt must not claim a physical result.");
    }

    private static void RejectsUnsafeRevision()
    {
        StorageSnapshot snapshot = Snapshot() with
        {
            SourceRevision = @"C:\private\revision"
        };
        StorageLayoutPlan plan = new StoragePlanner().Plan(
            snapshot,
            Policy(),
            Now.AddMinutes(1));
        Check.Throws<ArgumentException>(
            () => StorageContinuityReceiptFactory.Create(
                "receipt:storage:simulation:4",
                snapshot,
                plan,
                Now.AddMinutes(1)),
            "Receipt source revisions must not expose paths.");
    }

    private static StorageSnapshot Snapshot() =>
        new(
            StorageContractNames.Snapshot,
            "node:fixture:continuity",
            $"disk:sha256:{new string('a', 64)}",
            137_438_953_472,
            4096,
            Now,
            "storage.fixture",
            "test-v1",
            StorageMediaKind.Virtual,
            new(true, false, false, false, false, false));

    private static StoragePolicy Policy() =>
        StoragePolicy.ProvisionalDefaults with { MinimumFreeBytes = 0 };
}
