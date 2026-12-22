using System.Security.Cryptography;
using System.Text;

namespace Swarm.Storage.Contracts;

public static class StorageDigest
{
    private const string Prefix = "sha256:";

    public static string Sha256<T>(T value) =>
        Sha256(StorageJson.CanonicalSerialize(value));

    public static string Sha256(string canonicalJson)
    {
        byte[] digest = SHA256.HashData(Encoding.UTF8.GetBytes(canonicalJson));
        return Prefix + Convert.ToHexString(digest).ToLowerInvariant();
    }

    public static bool IsSha256(string value) =>
        value.Length == Prefix.Length + 64 &&
        value.StartsWith(Prefix, StringComparison.Ordinal) &&
        value.AsSpan(Prefix.Length).IndexOfAnyExcept(
            "0123456789abcdef") < 0;
}
