import { describe, expect, it } from "vitest";
import { ingestAtmanPhoneSample, type AtmanLocalSessionSnapshot, type AtmanLocalCustody, type AtmanLocalCommit } from "../src/integrations/device/atman-phone-ingest.js";
const base: AtmanLocalSessionSnapshot = {
  consent: { sessionRef: "fixture", deviceRef: "phone", nodeRef: "node", purpose: "ambient-magnetic-observation", grantedAt: "2026-01-01T00:00:00.000Z", expiresAt: "2026-01-01T01:00:00.000Z", revoked: false },
  cursor: null, receivedAt: "2026-01-01T00:00:05.000Z",
  heartbeat: { nodeRef: "node", receipt: { id: "fixture-heartbeat", sourceRef: "fixture-node", capturedAt: "2026-01-01T00:00:04.000Z", standing: "source_record" } }
};
const raw = JSON.stringify({contract:"atman-phone-sample/v1", frame:"device-frame", unit:"microtesla", accuracy:3, sample:{sequence:1,t:"2026-01-01T00:00:03.000Z",x:10,y:20,z:30}});
const fixture = (initial: AtmanLocalSessionSnapshot = base) => {
  let snapshot = initial;
  const committed: AtmanLocalCommit[] = [];
  const custody: AtmanLocalCustody = { async transact(_, callback) {
    const result = await callback(snapshot);
    snapshot = {...snapshot, cursor:result.projection.nextCursor};
    committed.push(result);
    return result;
  }};
  return {custody, committed};
};
const params = {raw,sessionRef:"fixture",authenticatedDeviceRef:"phone",localNodeRef:"node",maxHeartbeatAgeMs:5000};
describe("Atman local phone ingress (synthetic custody)", () => {
  it("binds an existing heartbeat reference and never returns raw vectors", async () => {
    const {custody,committed} = fixture();
    const result = await ingestAtmanPhoneSample({...params,custody});
    expect(result.nodeHeartbeatReceiptId).toBe("fixture-heartbeat");
    expect(result.projection.receipts).toHaveLength(1);
    expect(result.sensorAccuracy).toBe(3);
    expect(JSON.stringify(result)).not.toContain('"x":');
    expect(committed).toHaveLength(1);
    await expect(ingestAtmanPhoneSample({...params,custody})).rejects.toThrow("sample_order_or_time_denied");
    expect(committed).toHaveLength(1);
  });
  it("rejects missing and wrong-node heartbeat", async () => {
    for (const heartbeat of [null,{...base.heartbeat!, nodeRef:"other"}]) {
      const {custody,committed}=fixture({...base,heartbeat});
      await expect(ingestAtmanPhoneSample({...params,custody})).rejects.toThrow("verified_node_heartbeat_required");
      expect(committed).toHaveLength(0);
    }
  });
  it("rejects revoked consent and untrusted extra fields", async () => {
    const {custody,committed}=fixture({...base,consent:{...base.consent,revoked:true}});
    await expect(ingestAtmanPhoneSample({...params,custody})).rejects.toThrow("consent_or_pairing_denied");
    await expect(ingestAtmanPhoneSample({...params,custody,raw:JSON.stringify({...JSON.parse(raw),credential:"not-allowed"})})).rejects.toThrow("invalid_phone_envelope");
    expect(committed).toHaveLength(0);
  });
  it("rejects stale or future heartbeat", async () => {
    for (const capturedAt of ["2025-12-31T23:59:59.000Z","2026-01-01T00:00:06.000Z"]) {
      const {custody}=fixture({...base,heartbeat:{...base.heartbeat!,receipt:{...base.heartbeat!.receipt,capturedAt}}});
      await expect(ingestAtmanPhoneSample({...params,custody})).rejects.toThrow("verified_node_heartbeat_required");
    }
  });
});
