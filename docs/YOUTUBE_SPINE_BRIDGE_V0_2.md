# YouTube Spine Bridge v0.2 — consent-bound candidate

Status: A–E implementation candidate; F explicitly held. Stacked on PR #551,
head 2a09ff6d04f4bdb905703a7390f7f72d5e7be7e9.
No live credentials, subscription, listener, cloud configuration, real provider
data, publication, deployment or private Spine implementation is included.

## A — scope and consent

One dedicated, deliberately consenting account and one validated channel ID.
The private host must attest an active OAuth grant with exactly
`https://www.googleapis.com/auth/youtube.readonly`; the adapter requests only
the authenticated channels.list mine=true ID projection and fails closed if the
channel is not among those returned. No fallback to public API-key ownership
claims. Explicit consent has a maximum 24-hour expiry. Scope is rechecked
before verified acceptance. A boolean input is a local opt-in, not identity
proof or an OAuth implementation. The private host must implement the official
OAuth flow (including CSRF/state, appropriate PKCE, token handling, and
account binding) and enforce its attestation independently. No host binding
exists in this PR.

## B — provider callback boundary

The adapter creates a topic, not a subscription. The host must initiate the
official HTTPS subscription after pilot approval. A pending challenge is
bound to its exact topic and a two-minute window; the accepted provider lease
is clamped to consent expiry. Subscribe challenge is not proof of POST origin.
The unmounted Request handler accepts only the host-configured exact HTTPS
endpoint, GET challenge or POST Atom, bounded UTF-8 streaming (64 KiB, two
seconds), and single in-flight processing. It does not fetch URLs from XML.
An intentionally narrow single-entry Atom grammar accepts the expected
namespace declarations, fixed identity fields and documented standard
elements; rejects DTDs, entity declarations, processing instructions other
than the supported XML prolog, namespace rebinding, nested/unrecognised
structures, oversized or malformed input. No entity expansion. Live variation
in provider framing, challenge fields or feed format remains unverified; use
recorded, consented samples and review before widening the grammar.

## C — reconciliation and authentication boundary

Treat each notification as an untrusted *hint*, never as a verified upload,
metadata change, or authenticated delivery. Require current channel ownership
and read scope through the trusted host port; re-fetch the exact video through
the fixed videos.list endpoint (id, channelId and public privacy status only).
Reject mismatch/non-public/missing records. A verified hint means only that the
video was independently found on the scoped public channel, not that the
callback came from Google or that a particular change occurred. Private host
port must enforce fixed API origin, GET only, no redirects, bounded response,
dedicated credentials, TLS verification and no sensitive logging. Provider
authentication, if available and validated, is a separate pilot gate.
Coalesce per-video hints for up to 15 minutes, not exact event identity;
limit 64 keys per instance, no early eviction, one provider workflow per
second, 30-second backoff on upstream errors, two-second per-call timeout
closes the session. No absolute guarantees about provider quotas or delivery.

## D — deletion and revocation

Only transient in-process IDs/expiry are retained. No payload/title/comment,
account information, token, derived hash, persistent store or metrics are
retained. Revoke/expiry clears keys and channel reference, and cancels active
port work. Host must call sweep periodically even when idle and independently
trigger disconnect on expiry, explicit user revocation or authorization loss.
Disconnect denies immediately, then asks the private host to unsubscribe,
revoke the dedicated OAuth grant and delete provider data; each step reports
confirmed or unverified. Host must make these actions idempotent, handle
retries/unknown outcomes, and apply deletion across its own stores, backups
and logging. No actual external teardown occurred in tests. Expiry cleanup is
host-scheduled, not an autonomous service or background job. Dedup is transient
and restart loses it. No old grant can reopen this instance.

## E — operational receipt boundary

Explicit local probe (not per-delivery receipt) uses existing provenance and
external-observation contracts, standing hypothesis and mode unactivated.
IDs are locally generated host instance/sequence identifiers, never derived
from provider identity. Host must assign a unique non-provider instance
number per lifetime. No authorityRef, contentHash, provider identifier,
payload, event timestamp or provider metric crosses this receipt seam.
No canonical state mutation, private kernel dependency or cryptography.
Receipt delivery, durable policy and actual local/physical Heartbeat not
wired. Public repo legal notice unchanged.

## F — held pilot gate

No real OAuth login, keys, subscription or callback registration in A–E.
Before F, require explicit approval of the controlled channel and hosting,
user-facing privacy/consent and deletion process, private port implementation
and review, compliance review, retention enforcement, provider-format
integration tests, endpoint authentication strategy, quota/rate limits,
independent security review, and teardown drill. Real pilot receipt needs
observed provider delivery and scoped verification separately; no automatic
likes/views/comments/uploads, analytics or personal surveillance.

Run: `bun test tests/youtube-consent-bridge.test.ts tests/youtube-spine-bridge.test.ts tests/observation-freshness.test.ts`,
`bun run test:residence-phase`, `bun run check`. No dependencies added.
Rollback by abandoning this stacked draft, without changing parent #551.

Official references:
- https://developers.google.com/youtube/data/guides/push_notifications
- https://developers.google.com/youtube/data/guides/authentication
- https://developers.google.com/youtube/terms/developer-policies
