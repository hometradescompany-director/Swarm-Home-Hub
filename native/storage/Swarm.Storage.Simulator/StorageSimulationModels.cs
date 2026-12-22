using Swarm.Storage.Contracts;

namespace Swarm.Storage.Simulator;

public sealed record StorageSimulationManifest(
    string Contract,
    StorageSnapshot Snapshot,
    StoragePolicy Policy,
    DateTimeOffset EvaluatedAt,
    string PayloadDigest
);

public sealed record StorageSimulationReplayResult(
    bool Accepted,
    StorageSimulationManifest? Manifest,
    StorageLayoutPlan? Plan,
    StorageRefusal? Refusal
);

public sealed class StorageSimulationBoundaryException(string message)
    : InvalidOperationException(message);

public sealed class StorageSimulationInterruptedException(string message)
    : IOException(message);
