# Proposal: voluntary personal distress check-in

**Design only, not an Android feature or a safety service.** This proposal adds
no Android bridge, device permissions, collection, storage, network access,
monitoring, background telemetry, support directory, or messaging. The accompanying pure state model
is an illustrative UI model, not an authorization mechanism. Nothing is wired
to the Hub, Atlas, an agent, or a device.

## Boundaries

- The user alone starts a check-in and may optionally express distress in their
  own words. No diagnosis, risk score, or inference from a report is proposed.
  Silence or distress is not permission to act.
- Never inspect pornography use, masturbation, browsing history, app activity,
  media, or private files to infer mental state. Ordinary sexual behavior is
  never evidence of self-harm or suicidal intent.
- Consent is off by default, explicit, specific to this session and revocable
  at any time. Choosing support options or a contact preview is separate from
  agreeing to a check-in and from each other; neither happens automatically.
- No automatic emergency call, third-party notification, or agent authority
  escalation. A future contact or emergency action requires separately
  documented, specific consent and safety review; this proposal does not
  authorize or implement it.
- The [device inventory receipt](DEVICE_INVENTORY_RECEIPT.md), including its
  `scopeRef`, is unrelated and cannot authorize this feature, personal data
  access, or behavioral monitoring. Reports must not be sent into residence
  events, handoffs, provenance receipts, agent context, or Atlas.

## Consent and navigation model

The model in `src/policy/distress-check-in-proposal.ts` holds only a screen
identifier. It accepts no report text, contact details, device metadata, or
consent token, and produces no effects. Its transitions are illustrative, not
proof that a user gave consent. Future implementation must bind each transition
to a genuine user gesture, enforce this boundary independently, and receive
privacy and safety review before deployment.

| Current screen | Explicit user action | Next screen |
| --- | --- | --- |
| off | Start check-in | consent |
| consent | Agree for this session | check-in |
| check-in | Show support options | support-options |
| check-in | Preview contacting a trusted person | contact-preview |
| support-options or contact-preview | Back | check-in |
| any | Revoke or close | off |

Every other action or unknown state fails closed to off. Restart, process
death, or leaving the flow ends the session; a later visit starts at off and
requires fresh agreement. There is no persisted consent, consent inherited
from another feature, background activation, send, call, or escalation
transition. A contact preview is not permission to contact anyone. Support
and contact choices are one-time navigation choices, not standing consent.

## Mock UI (non-interactive wireframes)

```text
OFF                         CONSENT
[Start a check-in]          A private, voluntary check-in.
                            Nothing is monitored or sent.
                            You may leave or revoke at any time.
                            [Agree for this session] [Not now]

CHECK-IN                    SUPPORT OPTIONS
How are you feeling?        Support options would be shown here.
[Optional words]            This mock has no directory or links.
[Show support options]      [Back] [Close / revoke]
[Preview trusted contact]
[Close / revoke]            CONTACT PREVIEW
                            No contact is selected or contacted.
                            Sending is not available in this proposal.
                            [Back] [Close / revoke]
```

These are static text, not an input form. A future UI must explain the exact
local processing and data lifetime before agreement, distinguish each choice,
make revocation readily accessible, and offer a way to leave without entering
text. Support content must be separately reviewed for accessibility, location,
accuracy, and limitations; the mock does not promise immediate help.

## Threat model and mitigations

| Threat | Design response / future review requirement |
| --- | --- |
| Covert surveillance or sexual-behavior profiling | No signals or permissions; explicitly prohibited sources and inferences above. |
| Coerced, bundled, stale, or forged consent | Off by default; session-only agreement and separate choices; revoke/close resets. A future UI must verify direct user gestures and not rely on this model as proof. |
| Distress interpreted as intent or an emergency command | No classification, automatic action, or authority transfer; support and contact are user choices. |
| Contact or emergency action without consent | No sending, calls, notifications, or escalation in this PR. Future capabilities need distinct consent, confirmation and safety review. |
| Sensitive text exposed via logs, analytics, backups, other apps, or agents | This PR accepts and stores no text. A future design must keep processing on-device, suppress logs/telemetry and backups, minimize OS exposure, and review device compromise and screenshots. |
| Receipt or device metadata used to bypass consent | No inventory dependency; `scopeRef` is not authority. |
| Misleading support information or unavailable connectivity | No directory or network here; validate and maintain any future resource independently, and make its availability and limitations clear. |

## Data retention and deletion

This PR collects and retains no personal data, and has no telemetry or
third-party sharing. The state model contains only the current screen in
caller-owned memory; it is not persisted. Close, revoke, invalid transitions,
and process termination return or restore the flow to off.

For any separately reviewed future implementation, voluntary text should remain
on-device in ephemeral memory only, never be logged, backed up, synced, sent to
agents or third parties, or retained between sessions. Clear it on close,
revocation, timeout, or process death; define and test the timeout before
implementation. Do not retain consent, contact details, or check-in history.
Avoid claiming guaranteed memory erasure on a managed runtime or protection
against a compromised device. Any change to these rules requires new explicit
consent and privacy and safety review, not reuse of this proposal.
