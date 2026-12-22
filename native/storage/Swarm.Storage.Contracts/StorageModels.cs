namespace Swarm.Storage.Contracts;

public static class StorageContractNames
{
    public const string Snapshot = "SwarmHomeStorageSnapshot/v1";
    public const string Policy = "SwarmHomeStoragePolicy/v1";
    public const string LayoutPlan = "SwarmHomeStorageLayoutPlan/v1";
    public const string Receipt = "SwarmHomeStorageContinuityReceipt/v1";
    public const string PipeRequest = "SwarmHomeStoragePipeRequest/v1";
    public const string PipeResponse = "SwarmHomeStoragePipeResponse/v1";
    public const string SimulatorManifest = "SwarmHomeStorageSimulatorManifest/v1";
}

public enum StorageMediaKind
{
    Fixed,
    Removable,
    Virtual,
    Unknown
}

public enum StorageExtentRole
{
    Evidence,
    Workload,
    Cache
}

public sealed record StorageDeviceCapabilities(
    bool IdentityKnown,
    bool Removable,
    bool System,
    bool Boot,
    bool Recovery,
    bool ReadOnly
);

public sealed record StorageSnapshot(
    string Contract,
    string NodeRef,
    string DiskRef,
    ulong CapacityBytes,
    uint LogicalSectorBytes,
    DateTimeOffset ObservedAt,
    string Source,
    string SourceRevision,
    StorageMediaKind MediaKind,
    StorageDeviceCapabilities Capabilities
);

public sealed record StoragePolicy(
    string Contract,
    int SchemaVersion,
    int PolicyVersion,
    ulong AlignmentBytes,
    int HeadroomPercent,
    int CacheQuotaPercent,
    int EvidenceQuotaPercent,
    ulong MinimumFreeBytes,
    int MaxSnapshotAgeSeconds
)
{
    public static StoragePolicy ProvisionalDefaults { get; } = new(
        StorageContractNames.Policy,
        SchemaVersion: 1,
        PolicyVersion: 1,
        AlignmentBytes: 1_048_576,
        HeadroomPercent: 15,
        CacheQuotaPercent: 25,
        EvidenceQuotaPercent: 20,
        MinimumFreeBytes: 1_073_741_824,
        MaxSnapshotAgeSeconds: 300);
}

public sealed record StorageExtent(
    StorageExtentRole Role,
    ulong StartBytes,
    ulong LengthBytes
);

public sealed record StorageRefusal(
    string Code,
    string Detail
);

public sealed record StorageLayoutPlan(
    string Contract,
    bool Accepted,
    int SchemaVersion,
    int PolicyVersion,
    string SnapshotDigest,
    DateTimeOffset EvaluatedAt,
    IReadOnlyList<StorageExtent> Extents,
    ulong AllocatedBytes,
    ulong ReservedBytes,
    IReadOnlyList<string> Rationale,
    IReadOnlyList<StorageRefusal> Refusals,
    IReadOnlyList<string> Warnings
);

public sealed record StorageContinuityReceipt(
    string Contract,
    string ReceiptId,
    string SourceRef,
    DateTimeOffset CapturedAt,
    string Standing,
    string PlanDigest,
    string SourceRevision,
    string VerificationState,
    IReadOnlyList<string> Uncertainty,
    bool Simulated
);

public sealed record StorageInventoryResult(
    bool Accepted,
    IReadOnlyList<StorageSnapshot> Snapshots,
    IReadOnlyList<StorageRefusal> Refusals
)
{
    public static StorageInventoryResult Success(
        IReadOnlyList<StorageSnapshot> snapshots) =>
        new(
            Accepted: true,
            Snapshots: snapshots,
            Refusals: []);

    public static StorageInventoryResult Refused(params StorageRefusal[] refusals) =>
        new(
            Accepted: false,
            Snapshots: [],
            Refusals: refusals);
}

public interface IStorageInventoryAdapter
{
    Task<StorageInventoryResult> ReadAsync(
        CancellationToken cancellationToken = default);
}

public sealed record StoragePipeRequest(
    string Contract,
    string CorrelationId,
    DateTimeOffset RequestedAt,
    string Verb,
    System.Text.Json.JsonElement? Payload
);

public sealed record StoragePipePlanRequest(
    StorageSnapshot Snapshot,
    StoragePolicy Policy,
    string SnapshotDigest
);

public sealed record StoragePipeResponse(
    string Contract,
    string CorrelationId,
    bool Ok,
    string Verb,
    bool Simulated,
    System.Text.Json.JsonElement? Data,
    StorageRefusal? Refusal
);

public sealed record StoragePipeStatus(
    string Contract,
    bool PhysicalDiskWrites,
    bool AutomaticExecution,
    bool WorkerEnabled,
    string M6Compatibility
);

public sealed record StorageWorkerPolicy(
    bool Enabled,
    int PollIntervalSeconds,
    int OperationTimeoutSeconds,
    int MaxBackoffSeconds
)
{
    public static StorageWorkerPolicy DisabledDefault { get; } = new(
        Enabled: false,
        PollIntervalSeconds: 60,
        OperationTimeoutSeconds: 30,
        MaxBackoffSeconds: 300);
}

public sealed record StorageObservationResult(
    bool Accepted,
    bool SkippedOverlapping,
    StorageInventoryResult? Inventory,
    StorageRefusal? Refusal,
    TimeSpan Elapsed
);
