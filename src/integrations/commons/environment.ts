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
