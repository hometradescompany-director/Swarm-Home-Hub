import { COMMONS_ENVIRONMENT } from "./environment.js";
import { createProvenanceReceipt, type ProvenanceReceipt } from "../../provenance/receipt.js";

export type CommonsExitEvidence = Readonly<{
  schema: "SwarmCommonsExitEvidence/v1";
  simulationOnly: true;
  realReadiness: "not-assessed";
  authority: "none";
  receipt: ProvenanceReceipt;
}>;

/** Extract only a terminal fixture hash after caller has verified the local chain. */
export function terminalFixtureHash(receipt: unknown): string | null {
  if (!receipt || typeof receipt !== "object" || !("simulationOnly" in receipt) ||
      receipt.simulationOnly !== true || !("events" in receipt) || !Array.isArray(receipt.events)) return null;
  const event: unknown = receipt.events.at(-1);
  if (!event || typeof event !== "object" || !("type" in event) || event.type !== "safe_reset.verified" ||
      !("hash" in event) || typeof event.hash !== "string" || !/^[a-f0-9]{64}$/.test(event.hash)) return null;
  return event.hash;
}

/** Local observation only; never a readiness token or an authority grant. */
export function projectCommonsExitEvidence(hash: string, capturedAt: string): CommonsExitEvidence {
  if (!/^[a-f0-9]{64}$/.test(hash) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(capturedAt) ||
      !Number.isFinite(Date.parse(capturedAt)) || new Date(capturedAt).toISOString() !== capturedAt)
    throw new Error("Invalid Commons fixture evidence");
  return Object.freeze({
    schema: "SwarmCommonsExitEvidence/v1", simulationOnly: true,
    realReadiness: "not-assessed", authority: "none",
    receipt: createProvenanceReceipt({
      id: "commons:fixture:" + hash,
      sourceRef: COMMONS_ENVIRONMENT.sourceRepository + "@" + COMMONS_ENVIRONMENT.sourceRevision,
      capturedAt, standing: "source_record", contentHash: hash
    })
  });
}
