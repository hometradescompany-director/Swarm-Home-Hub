import { createProvenanceReceipt } from "../../provenance/receipt.js";
import { projectExternalObservation } from "../../observability/external-observation.js";
import { projectObservationFreshness } from "../../observability/observation-freshness.js";
import { projectAuditTimeline } from "../../observability/audit-timeline.js";
import { projectContinuityGapCandidates } from "../../observability/continuity-gap.js";

/** Trusted local session context, never taken from the phone payload. */
export interface AtmanLocalConsent {
  readonly sessionRef: string;
  readonly deviceRef: string;
  readonly nodeRef: string;
  readonly purpose: "ambient-magnetic-observation";
  readonly grantedAt: string;
  readonly expiresAt: string;
  readonly revoked: boolean;
}

interface MagneticSample {
  readonly sequence: number;
  readonly t: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const ref = /^[a-zA-Z0-9_-]{1,80}$/;
const sampleKeys = ["sequence", "t", "x", "y", "z"];
function instant(value: unknown): number {
  if (typeof value !== "string") throw new Error("invalid_timestamp");
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value)
    throw new Error("invalid_timestamp");
  return ms;
}
function parseSample(value: unknown): MagneticSample {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("invalid_sample");
  const s = value as Record<string, unknown>;
  if (Object.keys(s).length !== sampleKeys.length ||
      !sampleKeys.every(key => Object.hasOwn(s, key))) throw new Error("unexpected_sample_fields");
  if (typeof s.sequence !== "number" || !Number.isSafeInteger(s.sequence) || s.sequence < 1 ||
      typeof s.t !== "string") throw new Error("invalid_sample");
  instant(s.t);
  const components = [s.x, s.y, s.z];
  if (!components.every(v => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 100000))
    throw new Error("invalid_magnetic_components");
  return Object.freeze({ sequence: s.sequence, t: s.t, x: s.x as number, y: s.y as number, z: s.z as number });
}

/**
 * Local, bounded, stateless fixture/adapter seam. No collection, network,
 * persistence, residence mutation, or authority assignment. Caller authenticates
 * the paired device, loads live consent and previous cursor from local custody.
 * Results are source records, not independent sensor verification.
 */
export async function projectAtmanLocalWitness(input: {
  readonly consent: AtmanLocalConsent;
  readonly authenticatedDeviceRef: string;
  readonly localNodeRef: string;
  readonly receivedAt: string;
  readonly samples: readonly unknown[];
  readonly previousCursor: { readonly sessionRef: string; readonly sequence: number; readonly t: string } | null;
  readonly staleAfterMs: number;
}) {
  const c = input.consent;
  const now = instant(input.receivedAt);
  const start = instant(c.grantedAt);
  const end = instant(c.expiresAt);
  if (c.purpose !== "ambient-magnetic-observation" || c.revoked !== false ||
      end <= start || now < start || now >= end ||
      ![c.sessionRef, c.deviceRef, c.nodeRef].every(v => typeof v === "string" && ref.test(v)) ||
      c.deviceRef !== input.authenticatedDeviceRef || c.nodeRef !== input.localNodeRef)
    throw new Error("consent_or_pairing_denied");
  if (!Number.isSafeInteger(input.staleAfterMs) || input.staleAfterMs < 1 || input.staleAfterMs > 86400000)
    throw new Error("invalid_freshness_window");
  if (!Array.isArray(input.samples) || input.samples.length < 1 || input.samples.length > 256)
    throw new Error("invalid_batch_size");

  let sequence = input.previousCursor?.sequence ?? 0;
  let previousTime = input.previousCursor ? instant(input.previousCursor.t) : start;
  if (!Number.isSafeInteger(sequence) || sequence < 0 || previousTime < start || previousTime > now ||
      (input.previousCursor !== null && (sequence < 1 || input.previousCursor.sessionRef !== c.sessionRef)))
    throw new Error("invalid_previous_cursor");
  const samples = input.samples.map(parseSample);
  for (const s of samples) {
    const t = instant(s.t);
    if (s.sequence !== sequence + 1 || t < previousTime || t < start || t >= end || t > now)
      throw new Error("sample_order_or_time_denied");
    sequence = s.sequence;
    previousTime = t;
  }
  const subjectRef = "atman:" + c.sessionRef;
  const receipts = await Promise.all(samples.map(async s => {
    const encoded = new TextEncoder().encode(JSON.stringify([
      "atman-magnetic/v1", c.sessionRef, c.deviceRef, c.nodeRef, s.sequence,
      s.t, "device-frame", "microtesla", s.x, s.y, s.z
    ]));
    const digest = await crypto.subtle.digest("SHA-256", encoded);
    const contentHash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    return createProvenanceReceipt({
      id: subjectRef + ":" + s.sequence,
      sourceRef: c.deviceRef,
      capturedAt: s.t,
      standing: "source_record",
      contentHash
    });
  }));
  const observations = receipts.map(receipt => projectExternalObservation({
    subjectRef, category: "ambient-magnetic-observation", receipt, relatedRefs: [c.nodeRef]
  }));
  const timeline = projectAuditTimeline(observations);
  // Previous cursor is supplied by trusted local custody after a committed batch.
  const prior = input.previousCursor;
  const continuityTimeline = prior ? projectAuditTimeline([{
    subjectRef, category: "ambient-magnetic-observation",
    receiptId: subjectRef + ":" + prior.sequence, sourceRef: c.deviceRef,
    capturedAt: prior.t, standing: "source_record", relatedRefs: [c.nodeRef]
  }, ...observations]) : timeline;
  const heartbeat = projectObservationFreshness(subjectRef, observations, input.receivedAt, input.staleAfterMs);
  const last = samples.at(-1)!;
  return Object.freeze({
    contract: "atman-local-witness/v1" as const,
    custody: "local-only" as const,
    unit: "microtesla" as const,
    frame: "device-frame" as const,
    receivedAt: input.receivedAt,
    receipts: Object.freeze(receipts),
    timeline,
    heartbeat,
    continuityGaps: projectContinuityGapCandidates(continuityTimeline, input.staleAfterMs),
    nextCursor: Object.freeze({ sessionRef: c.sessionRef, sequence: last.sequence, t: last.t })
  });
}
