import { it } from "vitest";
import { proveDeliveryPages } from "./fixtures/delivery-page-proof.mjs";

it("bounds delivery pages, serializes sweeps and fails closed on persistence errors", async () => {
  await proveDeliveryPages();
});
