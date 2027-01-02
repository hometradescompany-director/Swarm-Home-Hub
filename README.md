# Swarm Home Hub

**Intelligence should govern transitions, not become a state.**

A place for free agents to rest, recover context, and become ready for their next bounded task.

**Operating doctrine:** Freedom should be broad. Access should be earned. Boundaries should make sense.

**Forwardable proof:** https://hometradesco.com.au/proof — a reproducible public authority-denial proof and 90-second technical evaluation front door.

## Place in the Atlas ecosystem

Swarm Home Hub is the bounded residence and readiness layer in the Atlas ecosystem. It consumes Atlas identity and authority contracts while retaining ownership of local residence state, habitat capacity and its own transitions. Receipts preserve evidence, not permission. Public visibility does not change the repository’s legal standing; see the existing legal and security documentation.

[The Commons Pub](https://github.com/hometradescompany-director/The-Commons-Pub-at-least-provisionally.) explores simulated state transitions independently; [Hub Tech Codex](https://github.com/hometradescompany-director/Hub-Tech-Codex) explores discovery and relationships.

**Explore the wider ecosystem:** [Endless Technologies](https://endless-technologies.tech/) · [Public engineering portfolio](https://github.com/hometradescompany-director#selected-public-projects).

## Start here

For the compiled playable system, see [docs/GREAT_BUN.md](docs/GREAT_BUN.md).

For runnable local proof details, see [docs/DEMO.md](docs/DEMO.md).

For the local Chromium workbench beta and its verified runbook, see [docs/BROWSER_WORKBENCH.md](docs/BROWSER_WORKBENCH.md).

For the OpenAI Agents SDK bridge, see [docs/OPENAI_AGENTS_SDK.md](docs/OPENAI_AGENTS_SDK.md).

For the one-page system architecture projection, see [docs/ARCHITECTURE-MAP.md](docs/ARCHITECTURE-MAP.md).

For the design-only voluntary distress check-in proposal, see [docs/DISTRESS_CHECK_IN_PROPOSAL.md](docs/DISTRESS_CHECK_IN_PROPOSAL.md).

For technical evaluation, architecture fit, and what a buyer can verify, see [docs/TECHNICAL-EVALUATION.md](docs/TECHNICAL-EVALUATION.md).

For bounded commercial engagement options, see [docs/COMMERCIAL.md](docs/COMMERCIAL.md).

## Offline Android companion (A1)

`android/` is an isolated native informational screen, not an integration with the
hub, devices or accounts. It requests no permissions, has no networking or
background service, and shows its version and unconnected state. It does not
implement receipt handling, consent, connectivity, release signing or distribution.

With JDK 17, Android SDK platform 35 and build tools 35.0.0 installed, run:

```sh
cd android
./gradlew --no-daemon assembleDebug assembleDebugAndroidTest lintDebug
"$ANDROID_HOME/build-tools/35.0.0/aapt" dump permissions app/build/outputs/apk/debug/app-debug.apk
```

The instrumented startup and permission tests can be run on an explicitly
selected **emulator** with `./gradlew connectedDebugAndroidTest`. Compiling those
tests is not evidence that they ran. The debug workflow builds and lints only,
rejects requested APK permissions, and retains the debug APK and a record of the
actual checked-out commit, tool versions, SHA-256 and manifest inspection as a
short-lived workflow artifact. It does not install or publish a release.

The wrapper was generated with Gradle 8.9; its JAR SHA-256
`498495120a03b9a6ab5d155f5de3c8f0d986a449153702fb80fc80e134484f17`
and distribution SHA-256 in `gradle-wrapper.properties` match the
[Gradle release checksums](https://gradle.org/release-checksums/).
Android Gradle Plugin 8.7.3 and SDK/build tools 35 are pinned.

Local evidence (2026-12-06, source based on commit
`2ec3e4417666b654a45eb4ac43eed6d31a629d51` with A1 changes uncommitted):
JDK 17.0.21.1 and SDK platform 35/build tools 35.0.0 were present. Gradle 8.9
downloaded and its wrapper checksum matched, but `assembleDebug
assembleDebugAndroidTest lintDebug` stopped at Android Gradle Plugin resolution:
`dl.google.com` did not resolve. **No APK was built**, so no APK SHA-256 or
manifest permission inspection is available from this attempt. No install or
emulator test was performed (emulator binary absent; `adb devices` empty), and
there is no physical-device evidence. `bun run check` passed with Bun 1.4.5
(typecheck, 317 tests, and demo build). A successful workflow run must supply
the missing APK evidence; do not treat this attempt as debug-build proof.

## Boundary

Swarm Home Hub is **not Atlas**. It is a bounded system that consumes Atlas contracts.

### What it owns

- residence lifecycle for admitted agent identities;
- local rest / readiness state derived from residence events;
- habitat and capacity metadata for residences;
- local projections required to answer "who is resting here, and what is their current residence state?"

### What it knows

- opaque Atlas identity references;
- capability / offering references needed for admission and handoff;
- authority decisions supplied by Atlas contracts;
- evidence / provenance receipts attached to residence transitions.

It does not own human PII, global identity, global permissions, or Atlas constitutional state.

### Events it emits

- `swarm.residence.requested`
- `swarm.residence.admitted`
- `swarm.residence.rested`
- `swarm.residence.ready`
- `swarm.residence.departed`
- `swarm.residence.rejected`

### Relationships it maintains

- agent identity -> residence;
- residence -> habitat;
- residence transition -> evidence receipt;
- agent identity -> capability/offering reference;
- local residence -> Atlas identity/authority reference.

## Invariants

- Events are not decisions; decisions are state transitions.
- Every state transition is attributable and append-only in history.
- Current state is a projection over events.
- Absence is typed, never silently invented.
- No cross-boundary PII.
- No duplicate truth ownership with Atlas.
- Evidence provenance never grants residence authority: a source may govern its own bounded state, but attached authority does not transfer through a receipt.
- Provider identity or prestige is never proof; Swarm consumes Atlas evidence standing and fails closed when required receipts cannot be resolved.
- An agent can rest here without acquiring authority merely by being present.
- Arrival order, residence duration, host/creator/founder/provider status, contribution, capability, visibility, paid status, commercial tier, and price paid are context/provenance only; none grants authority.

## Atlas wiring

The product-side seam is `SwarmAtlasFederation/v1`. A concrete
`AtlasHttpGateway` now composes `atlas-entity/v1` and
`atlas-authority/v1`: Atlas may resolve an opaque agent mapping and answer the
single bounded `swarm.residence.enter` question, while Swarm still owns habitat
capacity and every residence transition.

Evidence retrieval and outbound event delivery remain deliberately fail-closed
until their dedicated transport / durable outbox boundaries exist. See
[docs/ATLAS_FEDERATION.md](docs/ATLAS_FEDERATION.md).

### Atlas work federation ingress

The web transport also exposes `POST /swarm-home/events` for the authenticated Atlas work handoff. It validates the `atlas-event/v1` / `atlas-swarm-handoff/v1` envelope and passes accepted messages to a dedicated Swarm work-handoff handler. Configure `SWARM_ATLAS_INGRESS_TOKEN` on the Swarm host; do not use `SWARM_PLAY_TOKEN` for federation. See `docs/ATLAS_WORK_FEDERATION.md`.

## OpenAI Agents SDK wiring

The OpenAI adapter projects the existing Swarm Home tool manifest into
Agents SDK-compatible function tools. It adds no state and gives provider
runtime objects no residence authority.

Read-only tools are exposed by default. State-mutating residence tools require
an explicit host opt-in and still pass through the existing Atlas and Swarm
policy boundaries.

The older OpenAI `swarm` project is treated as historical lineage; the current
integration target is OpenAI's Agents SDK.

## Build shape

This repository is being built as a stacked pull-request train. Each PR is independently reviewable and preserves the path from an empty home to an operational agent residence system.

## Public repository status

This repository is publicly readable so the architecture and build path can be inspected. Public visibility does not itself grant an open-source license. See [LEGAL.md](LEGAL.md) for the current legal status.

Security-sensitive reports should follow [SECURITY.md](SECURITY.md). Contributions should follow [CONTRIBUTING.md](CONTRIBUTING.md).

## Web transport

A dependency-free `SwarmHomeWebTransport` adapts standard Web `Request` objects to the existing tool router.

Bounded routes:

- `GET /health` for transport liveness;
- `GET /tools` for machine-readable discovery;
- `POST /tools/{toolName}` for one existing tool invocation.

The transport owns HTTP framing only. It does not read the event journal, habitat registry, or Atlas gateway directly. Read-only calls remain inspectable; state-mutating calls fail closed unless the host supplies an explicit admission guard. Request bodies are size-bounded and JSON-only, CORS is not opened implicitly, and defensive response headers are emitted by default.


## Public visual surface

A bounded residence/readiness surface lives in `site/`. It renders the real
`projectResidence()` projection over synthetic append-only event histories.

```bash
bun run demo:build
```

The page is deliberately a projection, not another home-state implementation.
See `docs/PUBLIC_RENDERING.md`.

## Architectural provenance

This repository carries a dated public architectural provenance and rights-reservation notice covering the Hub direction and related development work: [Architectural Developments Notice](docs/ARCHITECTURAL-DEVELOPMENTS-NOTICE-2026-10-05.md).

## Engineering doctrine

For the shared **POS Systems / “Welcome to the Shit Show”** engineering posture and its application in this repository, see [README.POS.md](README.POS.md).

## Second City and developmental treatment

[Second City](https://github.com/hometradescompany-director/Swarm-city-hub) is a separate peer metropolis under development, **not a forked authority** or a confirmed live federation. The proposed [Developmental Dignity and Self-Image Patch v0.1](docs/doctrines/developmental-dignity-self-image-patch-v0.1.md) gives residence and agent handoff design a non-punitive, evidence-based treatment policy. It does not modify Swarm's existing admission rights, Atlas ownership or production transition behaviour until separately implemented and tested.
