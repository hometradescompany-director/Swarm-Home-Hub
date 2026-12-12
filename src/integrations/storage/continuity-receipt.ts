import {
  createProvenanceReceipt,
  type EvidenceStanding,
  type ProvenanceReceipt
} from "../../provenance/receipt.js";

const contract = "SwarmHomeStorageContinuityReceipt/v1" as const;
const sha256 = /^sha256:[0-9a-f]{64}$/;
const opaqueRef = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,255}$/;
const sourceRevision = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const utcTimestamp = /^\d{4}-\d\d-\d\dT.+Z$/;
const allowedUncertainty = new Set([
  "logical_profile_only",
  "physical_device_unmodified",
  "plan_not_authorization"
]);

export interface StorageContinuityReceiptProjection {
  readonly contract: typeof contract;
  readonly provenance: ProvenanceReceipt;
  readonly sourceRevision: string;
  readonly verificationState: "plan_validated" | "plan_refused";
  readonly uncertainty: readonly string[];
  readonly simulated: true;
}

type VerificationResult =
  | { readonly accepted: true; readonly receipt: StorageContinuityReceiptWire }
  | { readonly accepted: false; readonly reason: string };

interface StorageContinuityReceiptWire {
  readonly contract: typeof contract;
  readonly receipt_id: string;
  readonly source_ref: string;
  readonly captured_at: string;
  readonly standing: EvidenceStanding;
  readonly plan_digest: string;
  readonly source_revision: string;
  readonly verification_state: "plan_validated" | "plan_refused";
  readonly uncertainty: readonly string[];
  readonly simulated: true;
}

const exactKeys = new Set([
  "contract",
  "receipt_id",
  "source_ref",
  "captured_at",
  "standing",
  "plan_digest",
  "source_revision",
  "verification_state",
  "uncertainty",
  "simulated"
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function validateStorageContinuityReceipt(
  value: unknown
): VerificationResult {
  if (!isRecord(value)) return { accepted: false, reason: "not_an_object" };
  if (Object.keys(value).some(key => !exactKeys.has(key))) {
    return { accepted: false, reason: "unsupported_receipt_field" };
  }
  if (value.contract !== contract) {
    return { accepted: false, reason: "unsupported_contract" };
  }
  if (typeof value.receipt_id !== "string" ||
      !opaqueRef.test(value.receipt_id)) {
    return { accepted: false, reason: "invalid_receipt_id" };
  }
  if (typeof value.source_ref !== "string" ||
      !/^disk:sha256:[0-9a-f]{64}$/.test(value.source_ref)) {
    return { accepted: false, reason: "unsafe_source_ref" };
  }
  if (typeof value.captured_at !== "string" ||
      value.captured_at.length > 32 ||
      !utcTimestamp.test(value.captured_at) ||
      !Number.isFinite(Date.parse(value.captured_at))) {
    return { accepted: false, reason: "invalid_capture_time" };
  }
  if (value.standing !== "source_record") {
    return { accepted: false, reason: "unsupported_standing" };
  }
  if (typeof value.plan_digest !== "string" ||
      !sha256.test(value.plan_digest)) {
    return { accepted: false, reason: "invalid_plan_digest" };
  }
  if (typeof value.source_revision !== "string" ||
      !sourceRevision.test(value.source_revision)) {
    return { accepted: false, reason: "invalid_source_revision" };
  }
  if (value.verification_state !== "plan_validated" &&
      value.verification_state !== "plan_refused") {
    return { accepted: false, reason: "invalid_verification_state" };
  }
  if (!Array.isArray(value.uncertainty) ||
      value.uncertainty.length !== allowedUncertainty.size ||
      new Set(value.uncertainty).size !== allowedUncertainty.size ||
      value.uncertainty.some(item =>
        typeof item !== "string" || !allowedUncertainty.has(item))) {
    return { accepted: false, reason: "unsupported_uncertainty" };
  }
  if (value.simulated !== true) {
    return { accepted: false, reason: "simulation_state_required" };
  }

  return {
    accepted: true,
    receipt: value as unknown as StorageContinuityReceiptWire
  };
}

export function projectStorageContinuityReceipt(
  value: unknown
): StorageContinuityReceiptProjection {
  const validation = validateStorageContinuityReceipt(value);
  if (!validation.accepted) {
    throw new Error(
      `Storage continuity receipt refused: ${validation.reason}`
    );
  }

  const receipt = validation.receipt;
  return Object.freeze({
    contract,
    provenance: createProvenanceReceipt({
      id: receipt.receipt_id,
      sourceRef: receipt.source_ref,
      capturedAt: receipt.captured_at,
      standing: receipt.standing,
      contentHash: receipt.plan_digest
    }),
    sourceRevision: receipt.source_revision,
    verificationState: receipt.verification_state,
    uncertainty: Object.freeze([...receipt.uncertainty]),
    simulated: true
  });
}
