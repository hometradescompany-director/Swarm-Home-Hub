import { describe, expect, it } from "vitest";
import {
  projectStorageContinuityReceipt,
  validateStorageContinuityReceipt
} from "../src/integrations/storage/continuity-receipt.js";

const valid = {
  contract: "SwarmHomeStorageContinuityReceipt/v1",
  receipt_id: "receipt:storage:simulation:1",
  source_ref: `disk:sha256:${"a".repeat(64)}`,
  captured_at: "2026-12-07T21:01:00.0000000Z",
  standing: "source_record",
  plan_digest: "sha256:278fb8604da52c9b5a857d3f5db6bc5f8316283c98f5dccf8ddc81bcd498deb3",
  source_revision: "test-v1",
  verification_state: "plan_validated",
  uncertainty: [
    "logical_profile_only",
    "physical_device_unmodified",
    "plan_not_authorization"
  ],
  simulated: true
} as const;

describe("storage continuity receipt projection", () => {
  it("maps an opaque plan digest into an existing provenance receipt", () => {
    const projection = projectStorageContinuityReceipt(valid);
    expect(projection.provenance).toEqual({
      id: valid.receipt_id,
      sourceRef: valid.source_ref,
      capturedAt: valid.captured_at,
      standing: "source_record",
      contentHash: valid.plan_digest
    });
    expect(projection.provenance).not.toHaveProperty("authorityRef");
    expect(projection).not.toHaveProperty("type");
  });

  it("rejects authority, paths, and fields outside the published contract", () => {
    expect(validateStorageContinuityReceipt({
      ...valid,
      authority_ref: "atlas:authority:anything"
    }).accepted).toBe(false);
    expect(validateStorageContinuityReceipt({
      ...valid,
      source_ref: "\\\\.\\PhysicalDrive0"
    }).accepted).toBe(false);
    expect(validateStorageContinuityReceipt({
      ...valid,
      uncertainty: ["C:\\Users\\operator\\disk-secret"]
    }).accepted).toBe(false);
    expect(validateStorageContinuityReceipt({
      ...valid,
      uncertainty: ["logical_profile_only"]
    }).accepted).toBe(false);
  });

  it("requires simulated v0.1 evidence and an algorithm-labelled digest", () => {
    expect(validateStorageContinuityReceipt({
      ...valid,
      simulated: false
    }).accepted).toBe(false);
    expect(validateStorageContinuityReceipt({
      ...valid,
      plan_digest: "b".repeat(64)
    }).accepted).toBe(false);
  });

  it("never promotes planning refusal into authority", () => {
    const projection = projectStorageContinuityReceipt({
      ...valid,
      verification_state: "plan_refused"
    });
    expect(projection.verificationState).toBe("plan_refused");
    expect(projection.provenance).not.toHaveProperty("authorityRef");
    expect(projection).not.toHaveProperty("allowed");
  });
});
