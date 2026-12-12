namespace Swarm.Storage.Contracts;

public static class StorageContinuityReceiptFactory
{
    private const string LogicalProfileOnly = "logical_profile_only";
    private const string NoPhysicalMutation = "physical_device_unmodified";
    private const string NotAuthorization = "plan_not_authorization";

    public static StorageContinuityReceipt Create(
        string receiptId,
        StorageSnapshot snapshot,
        StorageLayoutPlan plan,
        DateTimeOffset capturedAt,
        bool simulated = true)
    {
        ArgumentNullException.ThrowIfNull(snapshot);
        ArgumentNullException.ThrowIfNull(plan);
        if (!simulated)
        {
            throw new ArgumentException(
                "Storage v0.1 continuity receipts must explicitly describe simulation.",
                nameof(simulated));
        }

        if (!StorageValidation.IsSafeOpaqueRef(receiptId))
        {
            throw new ArgumentException(
                "Receipt identity must be a bounded opaque reference.",
                nameof(receiptId));
        }

        if (!StorageValidation.IsOpaqueHashedDiskRef(snapshot.DiskRef))
        {
            throw new ArgumentException(
                "Receipt source must be an opaque hashed disk reference.",
                nameof(snapshot));
        }

        if (!StorageValidation.IsPortableToken(snapshot.SourceRevision, 128))
        {
            throw new ArgumentException(
                "Receipt source revision is invalid.",
                nameof(snapshot));
        }

        if (capturedAt.Offset != TimeSpan.Zero)
        {
            throw new ArgumentException(
                "Receipt capture time must be UTC.",
                nameof(capturedAt));
        }

        if (
            capturedAt < snapshot.ObservedAt ||
            capturedAt < plan.EvaluatedAt)
        {
            throw new ArgumentException(
                "Receipt capture time cannot predate its source or plan.",
                nameof(capturedAt));
        }

        string snapshotDigest = StorageDigest.Sha256(snapshot);
        if (!StringComparer.Ordinal.Equals(plan.SnapshotDigest, snapshotDigest))
        {
            throw new ArgumentException(
                "Plan snapshot digest does not match its continuity source.",
                nameof(plan));
        }

        if (
            !StringComparer.Ordinal.Equals(
                plan.Contract,
                StorageContractNames.LayoutPlan))
        {
            throw new ArgumentException(
                "Continuity evidence requires a supported layout plan.",
                nameof(plan));
        }

        return new(
            StorageContractNames.Receipt,
            receiptId,
            snapshot.DiskRef,
            capturedAt,
            Standing: "source_record",
            PlanDigest: StorageDigest.Sha256(plan),
            snapshot.SourceRevision,
            VerificationState: plan.Accepted
                ? "plan_validated"
                : "plan_refused",
            Uncertainty:
            [
                LogicalProfileOnly,
                NoPhysicalMutation,
                NotAuthorization
            ],
            simulated);
    }
}
