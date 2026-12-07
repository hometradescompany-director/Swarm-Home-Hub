using System.Text.Json;
using Swarm.Storage.Contracts;
using Swarm.Storage.Planner;
using Swarm.Storage.Simulator;

namespace Swarm.Storage.Tests;

public static class SimulatorTests
{
    private static readonly DateTimeOffset Now =
        new(2026, 12, 7, 22, 0, 0, TimeSpan.Zero);

    public static IEnumerable<(string Name, Action Test)> All()
    {
        yield return ("simulator: deterministic file-backed replay", ReplaysDeterministically);
        yield return ("simulator: corruption is detected", DetectsCorruption);
        yield return ("simulator: interruption never promotes an artifact", DoesNotPromoteInterruptedWrite);
        yield return ("simulator: real-disk-like input is rejected", RejectsPhysicalSnapshot);
    }

    private static void ReplaysDeterministically()
    {
        using IsolatedStorageSimulator simulator = new(new StoragePlanner());
        StorageSnapshot snapshot = SyntheticSnapshot();
        StoragePolicy policy = Policy();
        StorageSimulationManifest manifest = simulator.WriteManifestAsync(
            snapshot,
            policy,
            Now.AddMinutes(1)).GetAwaiter().GetResult();
        StorageSimulationReplayResult replay =
            simulator.ReplayAsync().GetAwaiter().GetResult();
        StorageLayoutPlan direct = new StoragePlanner().Plan(
            snapshot,
            policy,
            Now.AddMinutes(1));

        Check.True(replay.Accepted, "Completed synthetic replay must be accepted.");
        Check.True(
            simulator.HasCompletedArtifact,
            "Simulator must have one completed temporary artifact.");
        Check.Equal(
            manifest.PayloadDigest,
            replay.Manifest?.PayloadDigest,
            "Replay must preserve the manifest digest.");
        Check.Equal(
            StorageJson.CanonicalSerialize(direct),
            StorageJson.CanonicalSerialize(replay.Plan!),
            "File replay must reproduce the deterministic planner output.");
    }

    private static void DetectsCorruption()
    {
        using IsolatedStorageSimulator simulator = new(new StoragePlanner());
        simulator.WriteManifestAsync(
            SyntheticSnapshot(),
            Policy(),
            Now.AddMinutes(1)).GetAwaiter().GetResult();
        simulator.CorruptManifestAsync().GetAwaiter().GetResult();

        StorageSimulationReplayResult replay =
            simulator.ReplayAsync().GetAwaiter().GetResult();
        Check.False(replay.Accepted, "Corrupted fixture must not replay.");
        Check.True(
            replay.Refusal?.Code is
                "simulator_artifact_corrupt" or
                "simulator_artifact_digest_mismatch",
            "Corruption must produce a typed refusal.");
    }

    private static void DoesNotPromoteInterruptedWrite()
    {
        using IsolatedStorageSimulator simulator = new(new StoragePlanner());
        Check.Throws<StorageSimulationInterruptedException>(
            () => simulator.WriteManifestAsync(
                SyntheticSnapshot(),
                Policy(),
                Now.AddMinutes(1),
                interruptAfterHeader: true).GetAwaiter().GetResult(),
            "Interrupted synthetic writes must be explicit.");

        Check.False(
            simulator.HasCompletedArtifact,
            "Interrupted staging must never become a completed artifact.");
        Check.True(
            simulator.HasInterruptedArtifact,
            "Interrupted fixture evidence must remain confined to the temporary workspace.");
        StorageSimulationReplayResult replay =
            simulator.ReplayAsync().GetAwaiter().GetResult();
        Check.Equal(
            "simulator_artifact_missing",
            replay.Refusal?.Code,
            "Replay must refuse absent promoted artifacts.");
    }

    private static void RejectsPhysicalSnapshot()
    {
        using IsolatedStorageSimulator simulator = new(new StoragePlanner());
        StorageSnapshot physicalLike = SyntheticSnapshot() with
        {
            Source = "windows-storage-management",
            MediaKind = StorageMediaKind.Fixed
        };

        Check.Throws<StorageSimulationBoundaryException>(
            () => simulator.WriteManifestAsync(
                physicalLike,
                Policy(),
                Now.AddMinutes(1)).GetAwaiter().GetResult(),
            "Simulator must reject host inventory snapshots.");
        Check.False(
            simulator.HasCompletedArtifact,
            "Rejected input must create no artifact.");
    }

    private static StorageSnapshot SyntheticSnapshot() =>
        new(
            StorageContractNames.Snapshot,
            "node:fixture:simulator",
            "disk:fixture:simulator",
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
