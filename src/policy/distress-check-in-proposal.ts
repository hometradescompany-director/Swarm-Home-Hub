/**
 * Illustrative UI state only. This model grants no authority and performs no
 * collection, processing, storage, communication, or device integration.
 */
export type DistressCheckInState =
  | "off"
  | "consent"
  | "check-in"
  | "support-options"
  | "contact-preview";

export const initialDistressCheckInState: DistressCheckInState = "off";

export function transitionDistressCheckIn(state: unknown, action: unknown): DistressCheckInState {
  if (action === "revoke" || action === "close") return "off";

  switch (state) {
    case "off":
      return action === "start" ? "consent" : "off";
    case "consent":
      return action === "agree-for-session" ? "check-in" : "off";
    case "check-in":
      if (action === "show-support-options") return "support-options";
      if (action === "preview-contact") return "contact-preview";
      return "off";
    case "support-options":
    case "contact-preview":
      return action === "back" ? "check-in" : "off";
    default:
      return "off";
  }
}
