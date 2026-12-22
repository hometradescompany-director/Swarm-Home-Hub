using System.Diagnostics;
using Swarm.Storage.Contracts;

namespace Swarm.Storage.Observer;

public sealed class PeriodicStorageObserver
{
    private readonly IStorageInventoryAdapter _inventory;
    private readonly StorageWorkerPolicy _policy;
    private readonly Func<
        StorageInventoryResult,
        CancellationToken,
        Task> _observeLocally;
    private readonly SemaphoreSlim _singleFlight = new(1, 1);

    public PeriodicStorageObserver(
        IStorageInventoryAdapter inventory,
        StorageWorkerPolicy policy,
        Func<StorageInventoryResult, CancellationToken, Task> observeLocally)
    {
        ArgumentNullException.ThrowIfNull(inventory);
        ArgumentNullException.ThrowIfNull(observeLocally);
        if (policy.PollIntervalSeconds is < 15 or > 3600)
        {
            throw new ArgumentOutOfRangeException(
                nameof(policy),
                "Poll interval must be from 15 through 3600 seconds.");
        }

        if (policy.OperationTimeoutSeconds is < 5 or > 120)
        {
            throw new ArgumentOutOfRangeException(
                nameof(policy),
                "Operation timeout must be from 5 through 120 seconds.");
        }

        if (policy.MaxBackoffSeconds is < 1 or > 3600)
        {
            throw new ArgumentOutOfRangeException(
                nameof(policy),
                "Maximum backoff must be from 1 through 3600 seconds.");
        }

        _inventory = inventory;
        _policy = policy;
        _observeLocally = observeLocally;
    }

    public async Task RunAsync(CancellationToken cancellationToken)
    {
        if (!_policy.Enabled)
        {
            return;
        }

        TimeSpan interval = TimeSpan.FromSeconds(_policy.PollIntervalSeconds);
        TimeSpan maximumBackoff =
            TimeSpan.FromSeconds(_policy.MaxBackoffSeconds);
        TimeSpan backoff = Min(interval, maximumBackoff);
        using PeriodicTimer timer = new(interval);
        while (
            await timer.WaitForNextTickAsync(cancellationToken)
                .ConfigureAwait(false))
        {
            StorageObservationResult result =
                await ObserveOnceAsync(cancellationToken).ConfigureAwait(false);
            if (!result.Accepted && !result.SkippedOverlapping)
            {
                await Task.Delay(backoff, cancellationToken).ConfigureAwait(false);
                backoff = Min(
                    backoff + backoff,
                    maximumBackoff);
            }
            else if (result.Accepted)
            {
                backoff = Min(interval, maximumBackoff);
            }
        }
    }

    public async Task<StorageObservationResult> ObserveOnceAsync(
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();
        long started = Stopwatch.GetTimestamp();
        if (!await _singleFlight.WaitAsync(0, cancellationToken)
                .ConfigureAwait(false))
        {
            return new(
                Accepted: false,
                SkippedOverlapping: true,
                Inventory: null,
                Refusal: new(
                    "observer_already_running",
                    "A storage observation is already in flight."),
                Stopwatch.GetElapsedTime(started));
        }

        try
        {
            using CancellationTokenSource timeout =
                new(TimeSpan.FromSeconds(_policy.OperationTimeoutSeconds));
            using CancellationTokenSource linked =
                CancellationTokenSource.CreateLinkedTokenSource(
                    cancellationToken,
                    timeout.Token);
            StorageInventoryResult inventory;
            try
            {
                inventory = await _inventory
                    .ReadAsync(linked.Token)
                    .WaitAsync(linked.Token)
                    .ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (
                timeout.IsCancellationRequested &&
                !cancellationToken.IsCancellationRequested)
            {
                return new(
                    Accepted: false,
                    SkippedOverlapping: false,
                    Inventory: null,
                    Refusal: new(
                        "observer_timeout",
                        "Periodic read-only observation exceeded its operation limit."),
                    Stopwatch.GetElapsedTime(started));
            }

            if (!inventory.Accepted)
            {
                return new(
                    Accepted: false,
                    SkippedOverlapping: false,
                    inventory,
                    inventory.Refusals.FirstOrDefault() ??
                        new(
                            "observer_refused",
                            "Periodic read-only observation was refused."),
                    Stopwatch.GetElapsedTime(started));
            }

            try
            {
                await _observeLocally(inventory, linked.Token)
                    .WaitAsync(linked.Token)
                    .ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (
                timeout.IsCancellationRequested &&
                !cancellationToken.IsCancellationRequested)
            {
                return new(
                    Accepted: false,
                    SkippedOverlapping: false,
                    inventory,
                    Refusal: new(
                        "observer_callback_timeout",
                        "Local observation handling exceeded its operation limit."),
                    Stopwatch.GetElapsedTime(started));
            }

            return new(
                Accepted: true,
                SkippedOverlapping: false,
                inventory,
                Refusal: null,
                Stopwatch.GetElapsedTime(started));
        }
        finally
        {
            _singleFlight.Release();
        }
    }

    private static TimeSpan Min(TimeSpan left, TimeSpan right) =>
        left <= right ? left : right;
}
