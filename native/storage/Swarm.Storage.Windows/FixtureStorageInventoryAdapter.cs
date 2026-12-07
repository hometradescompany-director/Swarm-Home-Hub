using Swarm.Storage.Contracts;

namespace Swarm.Storage.Windows;

public sealed class FixtureStorageInventoryAdapter(
    IReadOnlyList<StorageSnapshot> snapshots) : IStorageInventoryAdapter
{
    private readonly IReadOnlyList<StorageSnapshot> _snapshots =
        snapshots.ToArray();

    public Task<StorageInventoryResult> ReadAsync(
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();
        return Task.FromResult(StorageInventoryResult.Success(_snapshots));
    }
}
