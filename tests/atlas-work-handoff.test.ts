import { describe, expect, it } from "vitest";
import { parseAtlasWorkRequestedEvent } from "../src/integrations/atlas/work-handoff.js";

const envelope = {
  contract: "atlas-event/v1",
  event_id: "atlas:event:utc-conformance",
  name: "atlas.work.requested",
  subject_ref: "atlas:subject:1",
  source_sequence: null,
  handoff_contract: "atlas-swarm-handoff/v1",
  work_kind: "example.work",
  parameters: {}
};

describe("Atlas work-request UTC conformance", () => {
  const accepted = [
    "2024-02-29T23:59:59Z", "2000-02-29T00:00:00Z",
    "2026-01-01T00:00:00Z", "2026-12-31T23:59:59.999Z",
    "2026-10-05T00:00:00.0Z", "2026-10-05T00:00:00.01Z",
    "2026-10-05T00:00:00.001Z", "2026-10-05T00:00:00.000Z"
  ];
  for (const occurred_at of accepted) {
    it("preserves " + occurred_at, () => {
      const result = parseAtlasWorkRequestedEvent({ ...envelope, occurred_at });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error);
      expect(result.event.occurredAt).toBe(occurred_at);
    });
  }
  const rejected: readonly unknown[] = [
    "1900-02-29T00:00:00Z", "2026-02-29T00:00:00Z",
    "2026-04-31T00:00:00Z", "2026-00-01T00:00:00Z",
    "2026-01-00T00:00:00Z", "2026-01-01T24:00:00Z",
    "2026-01-01T00:60:00Z", "2026-01-01T00:00:60Z",
    "2026-01-01T00:00Z", "2026-01-01T00:00:00",
    "2026-01-01T00:00:00+00:00", "2026-01-01T00:00:00-05:00",
    "2026-01-01T00:00:00.1234Z", "2026-01-01T00:00:00.Z",
    "2026-01-01T00:00:00z", "2026-01-01 00:00:00Z",
    "2026-01-01T00:00:00Z\n", "2026-01-01T00:00:00Z\r\n",
    "2026-01-01T00:00:00Z ", " 2026-01-01T00:00:00Z",
    "2026-01-01T00:00:00Zextra", "", null, undefined, 0, true, {}, []
  ];
  rejected.forEach((occurred_at, index) => {
    it("rejects invalid timestamp case " + index, () => {
      expect(parseAtlasWorkRequestedEvent({ ...envelope, occurred_at })).toEqual({
        ok: false, error: "occurred_at must be a valid ISO-8601 timestamp"
      });
    });
  });
  it("rejects an omitted timestamp", () => {
    expect(parseAtlasWorkRequestedEvent(envelope).ok).toBe(false);
  });
});
