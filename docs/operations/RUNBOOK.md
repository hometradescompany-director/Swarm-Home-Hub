# Swarm Home Hub operational runbook

## Severity
- SEV-1: authority bypass, provenance corruption, unsafe tool routing, or destructive journal/state corruption.
- SEV-2: residence lifecycle or platform door materially unavailable.
- SEV-3: bounded degradation with safe fallback.

## First response
1. Stop the affected transport/tool path if authority is uncertain.
2. Preserve journal events, provenance receipts, source commit, and failing input.
3. Do not repair by mutating historical events.
4. Roll back to the last known-good release if safer than live repair.
5. Re-run residence-phase and full checks before restoration.

Until a formal on-call rotation exists, repository ownership is the escalation path.

## Atlas ingress activation

The `POST /swarm-home/events` edge is fail-closed and separate from the peer
handshake and the control-plane metadata application.

Before activation, identify the actual operator-controlled host and obtain
approval for any paid runtime. Do not invent a hostname or add a tenant or
instance in this repository. The existing `kol` tenant has the display label
`sol`; the instance label is `primary`.

Store `SWARM_ATLAS_INGRESS_TOKEN` only in the Swarm deployment secret manager.
Configure Atlas with `SWARM_HANDOFF_URL` set to the verified HTTPS events
endpoint and `SWARM_HANDOFF_TOKEN` set to the same secret through Atlas's secret
manager. Never place either value in source control, CI logs, issue text, or
verification output.

Run the redacted transport verification:

```bash
SWARM_HANDOFF_URL="https://actual-host.example/swarm-home/events" \
SWARM_HANDOFF_TOKEN="<secret-from-atlas-secret-manager>" \
bun scripts/verify-atlas-ingress.mjs
```

The check requires HTTPS outside loopback, verifies `/health`, unauthenticated
`401`, malformed JSON `400`, and a bounded valid handoff `202`. A valid refusal
is intentionally also `202` and must carry a typed reason plus the incoming
`event_id` as `correlation_id`.

After the transport check, independently verify one bounded end-to-end work
request and the attributable `swarm.work.result` evidence through Atlas. An
ingress authentication success grants no work authority or remote mutation
right. Record only status codes, correlation IDs, typed reasons, commit SHA,
and timestamps; redact secrets and provider payload details.
