using System.IO.Pipes;
using System.Text;
using Swarm.Storage.Contracts;

namespace Swarm.Storage.Observer;

public sealed class StoragePipeClient(
    string pipeName,
    TimeSpan operationTimeout)
{
    private readonly string _pipeName = StoragePipeServer.ValidatePipeName(pipeName);
    private readonly TimeSpan _operationTimeout =
        ValidateOperationTimeout(operationTimeout);

    public async Task<StoragePipeResponse> CallAsync(
        StoragePipeRequest request,
        CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();
        using CancellationTokenSource timeout =
            new(_operationTimeout);
        using CancellationTokenSource linked =
            CancellationTokenSource.CreateLinkedTokenSource(
                cancellationToken,
                timeout.Token);
        byte[] requestBytes = Encoding.UTF8.GetBytes(StorageJson.Serialize(request));

        await using NamedPipeClientStream pipe = new(
            ".",
            _pipeName,
            PipeDirection.InOut,
            PipeOptions.Asynchronous);
        try
        {
            await pipe.ConnectAsync(
                checked((int)_operationTimeout.TotalMilliseconds),
                linked.Token).ConfigureAwait(false);
            await PipeFrameCodec.WriteAsync(
                pipe,
                requestBytes,
                PipeFrameCodec.MaximumFrameBytes,
                linked.Token).ConfigureAwait(false);
            byte[] responseBytes = await PipeFrameCodec.ReadAsync(
                pipe,
                PipeFrameCodec.MaximumFrameBytes,
                linked.Token).ConfigureAwait(false);
            return StorageJson.Deserialize<StoragePipeResponse>(
                Encoding.UTF8.GetString(responseBytes));
        }
        catch (OperationCanceledException) when (
            timeout.IsCancellationRequested &&
            !cancellationToken.IsCancellationRequested)
        {
            throw new TimeoutException(
                "Storage named-pipe operation exceeded its bounded timeout.");
        }
    }

    private static TimeSpan ValidateOperationTimeout(TimeSpan timeout)
    {
        if (timeout < TimeSpan.FromSeconds(5) ||
            timeout > TimeSpan.FromMinutes(2))
        {
            throw new ArgumentOutOfRangeException(
                nameof(timeout),
                "Pipe timeout must be from five seconds through two minutes.");
        }

        return timeout;
    }
}
