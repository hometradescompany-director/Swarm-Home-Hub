import type { Habitat } from "../../domain/habitat.js";
import type { HabitatId } from "../../domain/residence.js";
import type { InsertOnlyHabitatRegistry } from "../../registry/habitat-registry.js";

/** Discovery metadata only: never an admission grant or runtime activation. */
export const COMMONS_ENVIRONMENT = Object.freeze({
  schema: "SwarmCommonsEnvironment/v1",
  id: "habitat:commons",
  name: "The Commons Pub",
  kind: "communal-simulation",
  sourceRepository: "hometradescompany-director/The-Commons-Pub-at-least-provisionally.",
  sourceRevision: "c7696aaaa37ccdfdf7de8e68f3ecfaa9a5d84541",
  availability: "unavailable",
  participation: "opt-in",
  authority: "none",
} as const);

export type CommonsEnvironmentDescriptor = typeof COMMONS_ENVIRONMENT;

/** Discover exactly the pinned descriptor, with no authority or mutable state. */
export function discoverCommonsEnvironment(schema: unknown): CommonsEnvironmentDescriptor | null {
  return schema === COMMONS_ENVIRONMENT.schema ? COMMONS_ENVIRONMENT : null;
}

export type CommonsRegistrationResult = "registered" | "already-exists";

/** Explicit host bootstrap only. Never overwrite an existing habitat or open admission. */
export async function registerClosedCommons(
  registry: InsertOnlyHabitatRegistry,
  heartbeatStaleAfterMs: number
): Promise<CommonsRegistrationResult> {
  if (!Number.isFinite(heartbeatStaleAfterMs) || heartbeatStaleAfterMs < 0)
    throw new Error("Invalid Commons heartbeat policy");
  const habitat: Habitat = Object.freeze({
    id: COMMONS_ENVIRONMENT.id as HabitatId,
    name: COMMONS_ENVIRONMENT.name,
    capacity: 1,
    status: "closed",
    heartbeatStaleAfterMs
  });
  return await registry.putIfAbsent(habitat) ? "registered" : "already-exists";
}
