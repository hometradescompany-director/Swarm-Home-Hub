using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.Json.Serialization.Metadata;

namespace Swarm.Storage.Contracts;

public static class StorageJson
{
    private static readonly JsonSerializerOptions Options = CreateOptions();

    public static JsonSerializerOptions SerializerOptions => Options;

    public static string CanonicalSerialize<T>(T value)
    {
        JsonElement element = JsonSerializer.SerializeToElement(value, Options);
        using MemoryStream stream = new();
        using (Utf8JsonWriter writer = new(stream))
        {
            WriteCanonical(writer, element);
        }

        return Encoding.UTF8.GetString(stream.ToArray());
    }

    public static string Serialize<T>(T value) =>
        JsonSerializer.Serialize(value, Options);

    public static T Deserialize<T>(string json)
    {
        T? value = JsonSerializer.Deserialize<T>(json, Options);
        return value is null
            ? throw new JsonException($"Expected a JSON value for {typeof(T).Name}.")
            : value;
    }

    public static bool TryDeserialize<T>(string json, out T? value, out string? error)
    {
        try
        {
            value = Deserialize<T>(json);
            error = null;
            return true;
        }
        catch (JsonException exception)
        {
            value = default;
            error = exception.Message;
            return false;
        }
    }

    private static JsonSerializerOptions CreateOptions()
    {
        JsonSerializerOptions options = new(JsonSerializerDefaults.Web)
        {
            PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
            DictionaryKeyPolicy = JsonNamingPolicy.SnakeCaseLower,
            DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
            UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow,
            MaxDepth = 64,
            WriteIndented = false
        };
        options.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseLower));
        options.Converters.Add(new UInt64StringJsonConverter());
        options.Converters.Add(new UtcDateTimeOffsetJsonConverter());
        options.TypeInfoResolver = new DefaultJsonTypeInfoResolver();
        options.MakeReadOnly();
        return options;
    }

    private static void WriteCanonical(Utf8JsonWriter writer, JsonElement element)
    {
        switch (element.ValueKind)
        {
            case JsonValueKind.Object:
                writer.WriteStartObject();
                foreach (
                    JsonProperty property in element.EnumerateObject()
                        .OrderBy(item => item.Name, StringComparer.Ordinal))
                {
                    writer.WritePropertyName(property.Name);
                    WriteCanonical(writer, property.Value);
                }
                writer.WriteEndObject();
                break;
            case JsonValueKind.Array:
                writer.WriteStartArray();
                foreach (JsonElement item in element.EnumerateArray())
                {
                    WriteCanonical(writer, item);
                }
                writer.WriteEndArray();
                break;
            case JsonValueKind.String:
                writer.WriteStringValue(element.GetString());
                break;
            case JsonValueKind.Number:
                element.WriteTo(writer);
                break;
            case JsonValueKind.True:
                writer.WriteBooleanValue(true);
                break;
            case JsonValueKind.False:
                writer.WriteBooleanValue(false);
                break;
            case JsonValueKind.Null:
                writer.WriteNullValue();
                break;
            default:
                throw new JsonException($"Unsupported JSON value kind: {element.ValueKind}.");
        }
    }
}

public sealed class UInt64StringJsonConverter : JsonConverter<ulong>
{
    public override ulong Read(
        ref Utf8JsonReader reader,
        Type typeToConvert,
        JsonSerializerOptions options)
    {
        if (reader.TokenType is JsonTokenType.String)
        {
            string? value = reader.GetString();
            if (
                value is not null &&
                ulong.TryParse(
                    value,
                    System.Globalization.NumberStyles.None,
                    System.Globalization.CultureInfo.InvariantCulture,
                    out ulong parsed))
            {
                return parsed;
            }
        }

        throw new JsonException("Unsigned 64-bit storage values must be decimal strings.");
    }

    public override void Write(
        Utf8JsonWriter writer,
        ulong value,
        JsonSerializerOptions options) =>
        writer.WriteStringValue(
            value.ToString(System.Globalization.CultureInfo.InvariantCulture));
}

public sealed class UtcDateTimeOffsetJsonConverter : JsonConverter<DateTimeOffset>
{
    public override DateTimeOffset Read(
        ref Utf8JsonReader reader,
        Type typeToConvert,
        JsonSerializerOptions options)
    {
        if (
            reader.TokenType is JsonTokenType.String &&
            DateTimeOffset.TryParseExact(
                reader.GetString(),
                "O",
                System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.RoundtripKind,
                out DateTimeOffset parsed))
        {
            return parsed;
        }

        throw new JsonException("Storage timestamps must use round-trip ISO-8601 form.");
    }

    public override void Write(
        Utf8JsonWriter writer,
        DateTimeOffset value,
        JsonSerializerOptions options)
    {
        string timestamp = value
            .ToUniversalTime()
            .ToString("O", System.Globalization.CultureInfo.InvariantCulture);
        writer.WriteStringValue(
            timestamp.EndsWith("+00:00", StringComparison.Ordinal)
                ? string.Concat(timestamp.AsSpan(0, timestamp.Length - 6), "Z")
                : timestamp);
    }
}
