import { describe, expect, it } from "vitest";
import { probeCommonsFixture } from "../src/integrations/commons/adapter.js";
import { COMMONS_ENVIRONMENT } from "../src/integrations/commons/environment.js";

describe("Commons pinned fixture adapter", () => {
  it("is unavailable by default when host declines", async () => {
    expect(await probeCommonsFixture(false)).toEqual({ status: "unavailable" });
    expect(COMMONS_ENVIRONMENT.availability).toBe("unavailable");
  });
  it("runs the actual pinned simulator and verifies exit evidence", async () => {
    expect(await probeCommonsFixture(true)).toEqual({
      status: "verified-fixture", sourceRevision: COMMONS_ENVIRONMENT.sourceRevision
    });
    expect(COMMONS_ENVIRONMENT.availability).toBe("unavailable");
  });
});
