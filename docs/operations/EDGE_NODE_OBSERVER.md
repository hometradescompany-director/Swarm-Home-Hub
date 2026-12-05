# Local Swarm edge observer — #502
This is an optional companion to the existing compiled playable, not a second Swarm runtime. It records signed local observations of /play/health and never sends events to Atlas. Its Ed25519 identity is self-generated, not registered or trusted by Atlas. A signature does not establish physical device identity or truthful clock time. The residence journal remains in memory. The observer journal is separate operational evidence, not residence truth.

## Manual trial (ordinary user, Bun 1.4.5)
First verify the compiled playable through #503. Run it on 127.0.0.1:8787 with federation credentials unset and external binding disabled. Choose a new private absolute directory. Run:
```sh
bun scripts/edge-node-observer.mjs init "$HOME/swarm-observer-state"
bun scripts/edge-node-observer.mjs once "$HOME/swarm-observer-state"
bun scripts/edge-node-observer.mjs inspect "$HOME/swarm-observer-state"
bun scripts/edge-node-observer.mjs run "$HOME/swarm-observer-state"
```
Stop with Ctrl+C. Inspect again and run once to demonstrate sequence and identity continuity. Do not publish the private key or raw local journal. Windows ACLs are not validated by this implementation; Linux is the qualified target, WSL only after its separate preflight. Do not claim native hardware compatibility from WSL or CI.

## Proposed service, not installed
The example unit assumes a dedicated unprivileged account, installed reviewed Bun and source, a private initialized StateDirectory, and a separately started loopback runtime. Review paths and the systemd egress filter's availability on the actual host. No privileged installer, auto-start, or firewall modification is supplied. Service activation and reboot testing require operator approval. Run the manual trial first. The unit intentionally stops on error rather than looping on corrupt evidence.

The journal is fsync'd and hash-linked, capped at 8 MiB, and stops on full capacity, malformed tail, bad signature or stale writer lock. No automatic deletion or truncation. A crash can leave a partial record or lock; preserve the evidence and confirm no writer remains before operator recovery. There is no automated recovery or rotation yet. Private state directory ownership is required; protection against privileged/local same-user tampering and wholesale rollback is not claimed.

## Receiver audit
Atlas main 5d2eeb9875269dae4d26d28ed509cdb82dbe4667 implements POST /api/public/v1/events through serveGateway, parses atlas-event/v1, deduplicates on client slug + stable event UUID and inserts into system_events. This source inspection is not proof of deployed DB or client grant. Atlas heartbeat derivation is pure; this observer does not duplicate its liveness policy. Keep sending disabled. Existing Swarm result reporter and lifecycle owners retain responsibility for future pairing. No production credentials or endpoint probes.
