import { describe, expect, it } from "vitest";
import { SyntheticYouTubeSpineBridge } from "../src/integrations/youtube/synthetic-bridge.js";

const start = "2026-01-01T00:00:00.000Z";
const at = "2026-01-01T00:00:05.000Z";
const expires = "2026-01-01T00:01:00.000Z";
const grant = { run: 1, channel: 2, grantedAt: start, expiresAt: expires };
const fixture = { mode: "synthetic", channel: 2, event: 3, kind: "video.uploaded", occurredAt: at };
const bridge = () => new SyntheticYouTubeSpineBridge(grant);

describe("YouTube Spine Bridge v0.1 synthetic boundary", () => {
  it("projects an explicitly synthetic receipt with no authority or hash", () => {
    const result = bridge().ingest(fixture, at);
    expect(result.status).toBe("accepted");
    if (result.status !== "accepted") throw new Error("expected receipt");
    expect(result.receipt).toEqual({
      id: "fixture:youtube:1:2:3", sourceRef: "fixture:youtube:1:2",
      capturedAt: at, standing: "hypothesis",
    });
    expect(result.observation.category).toBe("synthetic.youtube.video.uploaded");
    expect(result.observation.receiptId).toBe(result.receipt.id);
    expect(result.mode).toBe("synthetic");
    expect(result.receipt.authorityRef).toBeUndefined();
    expect(result.receipt.contentHash).toBeUndefined();
  });
  it("reconciles exact replay but rejects conflicting reuse", () => {
    const b = bridge();
    expect(b.ingest(fixture, at).status).toBe("accepted");
    expect(b.ingest(fixture, at)).toEqual({ mode: "synthetic", status: "duplicate" });
    expect(() => b.ingest({ ...fixture, kind: "video.metadata_changed" }, at)).toThrow("fixture_conflict");
  });
  it("supports metadata changes as an independent fixture", () => {
    expect(bridge().ingest({ ...fixture, kind: "video.metadata_changed" }, at).status).toBe("accepted");
  });
  it("denies live, raw and extra-field payloads without reflecting them", () => {
    for (const input of [null, [], { ...fixture, mode: "live" },
      { ...fixture, title: "private" }, { ...fixture, token: "secret" },
      { ...fixture, channel: "UC-example" }, { ...fixture, kind: "comment.created" }]) {
      expect(() => bridge().ingest(input, at)).toThrow("invalid_fixture");
    }
  });
  it("denies foreign channel fixtures", () => {
    expect(() => bridge().ingest({ ...fixture, channel: 7 }, at)).toThrow("scope_denied");
  });
  it("denies noncanonical, future and pre-grant times", () => {
    for (const occurredAt of ["2026-01-01", "2026-02-30T00:00:00.000Z",
      "2026-01-01T00:00:06.000Z", "2025-12-31T23:59:59.000Z"]) {
      expect(() => bridge().ingest({ ...fixture, occurredAt }, at)).toThrow();
    }
  });
  it("reports unknown, current and stale local synthetic heartbeat", () => {
    const b = bridge();
    expect(b.heartbeat(start, 1000).state).toBe("unknown");
    b.ingest(fixture, at);
    expect(b.heartbeat(at, 1000)).toEqual({ mode: "synthetic", state: "current" });
    expect(b.heartbeat("2026-01-01T00:00:07.000Z", 1000).state).toBe("stale");
  });
  it("a duplicate does not refresh health", () => {
    const b = bridge();
    b.ingest(fixture, at);
    const later = "2026-01-01T00:00:07.000Z";
    b.ingest(fixture, later);
    expect(b.heartbeat(later, 1000).state).toBe("stale");
  });
  it("revocation clears local state and permanently denies further ingestion", () => {
    const b = bridge();
    b.ingest(fixture, at);
    b.revoke();
    expect(b.heartbeat(at, 1000).state).toBe("unknown");
    expect(() => b.ingest(fixture, at)).toThrow("consent_denied");
  });
  it("expires at the exact grant boundary and cannot reopen by rewinding time", () => {
    const b = bridge();
    b.ingest(fixture, at);
    expect(b.heartbeat(expires, 1000).state).toBe("unknown");
    expect(() => b.ingest(fixture, expires)).toThrow("consent_denied");
    expect(() => b.ingest(fixture, at)).toThrow();
  });
  it("bounds memory and fails closed rather than forgetting replay keys", () => {
    const b = bridge();
    for (let event = 1; event <= 64; event++) b.ingest({ ...fixture, event }, at);
    expect(() => b.ingest({ ...fixture, event: 65 }, at)).toThrow("fixture_capacity");
    expect(b.ingest({ ...fixture, event: 1 }, at).status).toBe("duplicate");
  });
  it("rejects invalid grant or clock rollback", () => {
    expect(() => new SyntheticYouTubeSpineBridge({ ...grant, expiresAt: start })).toThrow();
    expect(() => new SyntheticYouTubeSpineBridge({ ...grant, run: NaN })).toThrow();
    const b = bridge();
    b.heartbeat(at, 1000);
    expect(() => b.ingest(fixture, start)).toThrow("clock_rollback");
    expect(() => b.heartbeat(at, 0)).toThrow();
  });
});
