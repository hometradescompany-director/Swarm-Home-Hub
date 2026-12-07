using System.Buffers.Binary;

namespace Swarm.Storage.Observer;

public sealed class StoragePipeProtocolException(
    string code,
    string message) : IOException(message)
{
    public string Code { get; } = code;
}

public static class PipeFrameCodec
{
    public const int MaximumFrameBytes = 65_536;

    public static async Task<byte[]> ReadAsync(
        Stream stream,
        int maximumFrameBytes,
        CancellationToken cancellationToken)
    {
        ValidateMaximum(maximumFrameBytes);
        byte[] header = new byte[sizeof(uint)];
        await ReadExactlyAsync(
            stream,
            header,
            "frame_header",
            cancellationToken).ConfigureAwait(false);
        uint declaredLength = BinaryPrimitives.ReadUInt32BigEndian(header);
        if (declaredLength == 0)
        {
            throw new StoragePipeProtocolException(
                "empty_frame",
                "Pipe frames must contain at least one byte.");
        }

        if (declaredLength > maximumFrameBytes)
        {
            throw new StoragePipeProtocolException(
                "frame_too_large",
                $"Pipe frame exceeds the {maximumFrameBytes}-byte limit.");
        }

        byte[] payload = new byte[checked((int)declaredLength)];
        await ReadExactlyAsync(
            stream,
            payload,
            "frame_payload",
            cancellationToken).ConfigureAwait(false);
        return payload;
    }

    public static async Task WriteAsync(
        Stream stream,
        ReadOnlyMemory<byte> payload,
        int maximumFrameBytes,
        CancellationToken cancellationToken)
    {
        ValidateMaximum(maximumFrameBytes);
        if (payload.IsEmpty)
        {
            throw new StoragePipeProtocolException(
                "empty_frame",
                "Pipe frames must contain at least one byte.");
        }

        if (payload.Length > maximumFrameBytes)
        {
            throw new StoragePipeProtocolException(
                "frame_too_large",
                $"Pipe frame exceeds the {maximumFrameBytes}-byte limit.");
        }

        byte[] header = new byte[sizeof(uint)];
        BinaryPrimitives.WriteUInt32BigEndian(header, checked((uint)payload.Length));
        await stream.WriteAsync(header, cancellationToken).ConfigureAwait(false);
        await stream.WriteAsync(payload, cancellationToken).ConfigureAwait(false);
        await stream.FlushAsync(cancellationToken).ConfigureAwait(false);
    }

    private static async Task ReadExactlyAsync(
        Stream stream,
        Memory<byte> destination,
        string component,
        CancellationToken cancellationToken)
    {
        int total = 0;
        while (total < destination.Length)
        {
            int read = await stream.ReadAsync(
                destination[total..],
                cancellationToken).ConfigureAwait(false);
            if (read == 0)
            {
                throw new StoragePipeProtocolException(
                    "malformed_frame",
                    $"Pipe {component} ended before its declared length.");
            }

            total = checked(total + read);
        }
    }

    private static void ValidateMaximum(int maximumFrameBytes)
    {
        if (maximumFrameBytes is < 1 or > MaximumFrameBytes)
        {
            throw new ArgumentOutOfRangeException(
                nameof(maximumFrameBytes),
                $"Frame limit must be from 1 through {MaximumFrameBytes} bytes.");
        }
    }
}
