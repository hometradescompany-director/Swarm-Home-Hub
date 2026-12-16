import { describe, expect, it } from "vitest";
import { projectAtmanLocalWitness } from "../src/integrations/device/atman-local-witness.js";

const consent = { sessionRef: "fixture-session", deviceRef: "fixture-phone", nodeRef: "fixture-node",
  purpose: "ambient-magnetic-observation" as const, grantedAt: "2026-01-01T00:00:00.000Z",
  expiresAt: "2026-01-01T01:00:00.000Z", revoked: false };
const sample = { sequence: 1, t: "2026-01-01T00:00:01.000Z", x: 20, y: 30, z: -15 };
const input = { consent, authenticatedDeviceRef: consent.deviceRef, localNodeRef: consent.nodeRef,
  receivedAt: "2026-01-01T00:00:10.000Z", samples: [sample], previousCursor: null, staleAfterMs: 5000 };
describe("Atman local witness", () => {
  it("uses canonical receipts, local freshness and no authority", async () => {
    const result = await projectAtmanLocalWitness(input);
    expect(result.heartbeat.state).toBe("stale");
    expect(result.receipts[0]?.standing).toBe("source_record");
    expect(result.receipts[0]?.authorityRef).toBeUndefined();
    expect(result.receipts[0]?.contentHash).toMatch(/^[a-f0-9]{64}$/);
    expect(result.timeline[0]?.receiptId).toBe(result.receipts[0]?.id);
    expect(JSON.stringify(result)).not.toContain('"x":');
    expect(result).toEqual(await projectAtmanLocalWitness(input));
  });
  it("detects candidate gaps and advances cursor", async () => {
    const result = await projectAtmanLocalWitness({ ...input, samples: [
      sample, { ...sample, sequence: 2, t: "2026-01-01T00:00:09.000Z" }
    ] });
    expect(result.heartbeat.state).toBe("current");
    expect(result.continuityGaps[0]?.standing).toBe("candidate_gap");
    expect(result.nextCursor.sequence).toBe(2);
    const next = await projectAtmanLocalWitness({ ...input, receivedAt: "2026-01-01T00:00:30.000Z", previousCursor: result.nextCursor, samples: [{ ...sample, sequence: 3, t: "2026-01-01T00:00:25.000Z" }] });
    expect(next.continuityGaps[0]?.beforeReceiptId).toBe(result.receipts[1]?.id);
  });
  it("rejects revocation, expiry, and unpaired devices", async () => {
    await expect(projectAtmanLocalWitness({ ...input, consent: { ...consent, revoked: true } })).rejects.toThrow("consent_or_pairing_denied");
    await expect(projectAtmanLocalWitness({ ...input, receivedAt: consent.expiresAt })).rejects.toThrow("consent_or_pairing_denied");
    await expect(projectAtmanLocalWitness({ ...input, authenticatedDeviceRef: "wrong" })).rejects.toThrow("consent_or_pairing_denied");
  });
  it("rejects extra fields, bad components, future timestamps and replay", async () => {
    await expect(projectAtmanLocalWitness({ ...input, samples: [{ ...sample, location: "forbidden" }] })).rejects.toThrow("unexpected_sample_fields");
    await expect(projectAtmanLocalWitness({ ...input, samples: [{ ...sample, x: Infinity }] })).rejects.toThrow("invalid_magnetic_components");
    await expect(projectAtmanLocalWitness({ ...input, samples: [{ ...sample, t: "2026-01-01T00:00:11.000Z" }] })).rejects.toThrow("sample_order_or_time_denied");
    await expect(projectAtmanLocalWitness({ ...input, previousCursor: { sessionRef: consent.sessionRef, sequence: 1, t: sample.t } })).rejects.toThrow("sample_order_or_time_denied");
  });
});
