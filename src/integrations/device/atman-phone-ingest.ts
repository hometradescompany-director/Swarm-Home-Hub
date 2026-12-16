import { projectAtmanLocalWitness, type AtmanLocalConsent } from "./atman-local-witness.js";
import type { ProvenanceReceipt } from "../../provenance/receipt.js";

type Projection = Awaited<ReturnType<typeof projectAtmanLocalWitness>>;
type Cursor = Projection["nextCursor"];
export interface AtmanVerifiedLocalHeartbeat {
  readonly nodeRef: string;
  readonly receipt: ProvenanceReceipt;
}
export interface AtmanLocalSessionSnapshot {
  readonly consent: AtmanLocalConsent;
  readonly cursor: Cursor | null;
  readonly heartbeat: AtmanVerifiedLocalHeartbeat | null;
  readonly receivedAt: string;
}
export interface AtmanLocalCommit {
  readonly projection: Projection;
  readonly nodeHeartbeatReceiptId: string;
  readonly sensorAccuracy: 1 | 2 | 3;
}
/** Host-owned custody. It must serialize transactions, resolve verified node
 * Heartbeat evidence, recheck consent/expiry at commit, and atomically append
 * receipts and advance the cursor. A failed callback commits nothing.
 * This interface is not an authentication, database or Heartbeat implementation. */
export interface AtmanLocalCustody {
  transact(sessionRef: string, callback: (snapshot: AtmanLocalSessionSnapshot) => Promise<AtmanLocalCommit>): Promise<AtmanLocalCommit>;
}
function parsePhoneEnvelope(raw: string): { sample: unknown; accuracy: 1 | 2 | 3 } {
  if (typeof raw !== "string" || new TextEncoder().encode(raw).length > 4096)
    throw new Error("phone_envelope_size_denied");
  const v: unknown = JSON.parse(raw);
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("invalid_phone_envelope");
  const e = v as Record<string, unknown>;
  const keys = ["contract","frame","unit","accuracy","sample"];
  if (Object.keys(e).length !== keys.length || !keys.every(k => Object.hasOwn(e,k)) ||
      e.contract !== "atman-phone-sample/v1" || e.frame !== "device-frame" ||
      e.unit !== "microtesla" || (e.accuracy !== 1 && e.accuracy !== 2 && e.accuracy !== 3))
    throw new Error("invalid_phone_envelope");
  return { sample: e.sample, accuracy: e.accuracy };
}

/** Adapter for an already authenticated local transport, e.g. explicitly
 * paired USB. The payload cannot introduce credentials or session authority.
 * No network I/O, raw retention, authority grant, or cloud export. */
export async function ingestAtmanPhoneSample(input: {
  readonly raw: string;
  readonly sessionRef: string;
  readonly authenticatedDeviceRef: string;
  readonly localNodeRef: string;
  readonly custody: AtmanLocalCustody;
  readonly maxHeartbeatAgeMs: number;
}): Promise<AtmanLocalCommit> {
  const envelope = parsePhoneEnvelope(input.raw);
  if (!Number.isSafeInteger(input.maxHeartbeatAgeMs) || input.maxHeartbeatAgeMs < 1 ||
      input.maxHeartbeatAgeMs > 86400000) throw new Error("invalid_heartbeat_window");
  return input.custody.transact(input.sessionRef, async snapshot => {
    if (snapshot.consent.sessionRef !== input.sessionRef) throw new Error("session_mismatch");
    const hb = snapshot.heartbeat;
    const now = Date.parse(snapshot.receivedAt);
    const observed = Date.parse(hb?.receipt.capturedAt ?? "");
    if (!hb || hb.nodeRef !== input.localNodeRef || !hb.receipt.id.trim() ||
        hb.receipt.absence || !["source_record","direct_observation"].includes(hb.receipt.standing) ||
        !Number.isFinite(now) || !Number.isFinite(observed) ||
        observed > now || now - observed > input.maxHeartbeatAgeMs)
      throw new Error("verified_node_heartbeat_required");
    const projection = await projectAtmanLocalWitness({
      consent: snapshot.consent, authenticatedDeviceRef: input.authenticatedDeviceRef,
      localNodeRef: input.localNodeRef, receivedAt: snapshot.receivedAt,
      samples: [envelope.sample], previousCursor: snapshot.cursor,
      staleAfterMs: input.maxHeartbeatAgeMs
    });
    // Link is explicit and separate; neither receipt grants residence authority.
    return Object.freeze({ projection, nodeHeartbeatReceiptId: hb.receipt.id,
      sensorAccuracy: envelope.accuracy });
  });
}
