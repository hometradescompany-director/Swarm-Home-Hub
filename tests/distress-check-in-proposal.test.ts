import { describe, expect, it } from "vitest";
import {
  initialDistressCheckInState,
  transitionDistressCheckIn as transition
} from "../src/policy/distress-check-in-proposal.js";

describe("distress check-in proposal", () => {
  it("starts off and requires a user start and session-specific agreement", () => {
    expect(initialDistressCheckInState).toBe("off");
    expect(transition("off", "agree-for-session")).toBe("off");
    expect(transition("off", "start")).toBe("consent");
    expect(transition("consent", "agree-for-session")).toBe("check-in");
  });

  it("requires a separate choice for each optional view", () => {
    expect(transition("consent", "show-support-options")).toBe("off");
    expect(transition("consent", "preview-contact")).toBe("off");
    expect(transition("check-in", "show-support-options")).toBe("support-options");
    expect(transition("check-in", "preview-contact")).toBe("contact-preview");
    expect(transition("support-options", "preview-contact")).toBe("off");
    expect(transition("contact-preview", "show-support-options")).toBe("off");
    expect(transition("support-options", "back")).toBe("check-in");
    expect(transition("contact-preview", "back")).toBe("check-in");
  });

  it("revokes or closes from every state and requires fresh agreement", () => {
    for (const state of ["off", "consent", "check-in", "support-options", "contact-preview"]) {
      expect(transition(state, "revoke")).toBe("off");
      expect(transition(state, "close")).toBe("off");
    }
    expect(transition("off", "show-support-options")).toBe("off");
    expect(transition("off", "preview-contact")).toBe("off");
  });

  it("fails closed for unknown states, actions, inventory receipts and attempted sends", () => {
    expect(transition(undefined, "start")).toBe("off");
    expect(transition("unknown", "agree-for-session")).toBe("off");
    expect(transition("consent", { scopeRef: "inventory" })).toBe("off");
    for (const state of ["off", "consent", "check-in", "support-options", "contact-preview"]) {
      for (const action of ["send", "call-emergency", "notify", "escalate", "monitor", null]) {
        expect(transition(state, action)).toBe("off");
      }
    }
  });
});
