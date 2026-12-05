import { describe, expect, it } from "vitest";
import { COMMONS_ENVIRONMENT, discoverCommonsEnvironment } from "../src/integrations/commons/environment.js";

describe("Commons environment discovery", () => {
  it("returns the pinned, immutable, unavailable descriptor", () => {
    expect(discoverCommonsEnvironment("SwarmCommonsEnvironment/v1")).toBe(COMMONS_ENVIRONMENT);
    expect(Object.isFrozen(COMMONS_ENVIRONMENT)).toBe(true);
    expect(COMMONS_ENVIRONMENT.availability).toBe("unavailable");
    expect(COMMONS_ENVIRONMENT.authority).toBe("none");
    expect(COMMONS_ENVIRONMENT.participation).toBe("opt-in");
    expect(COMMONS_ENVIRONMENT.sourceRevision).toMatch(/^[a-f0-9]{40}$/);
  });
  it("rejects unknown versions and non-string schemas", () => {
    for (const schema of ["SwarmCommonsEnvironment/v2", "", null, undefined, {}, 1])
      expect(discoverCommonsEnvironment(schema)).toBeNull();
  });
});
