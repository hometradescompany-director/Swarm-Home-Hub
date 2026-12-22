# Contributing to Swarm Home Hub

- Preserve the existing residence/readiness state machine and event journal.
- Do not create a second truth store or parallel authority path.
- Keep Atlas authority distinct from Swarm residence/readiness ownership.
- Never infer authority from arrival order, residence duration, host/creator/founder/provider status, contribution, capability, or visibility.
- Preserve typed absence, contradiction, supersession, and provenance relationships.
- New transports must route through the existing door/router boundary.
- Add tests for lifecycle or authority invariants before merge.
- Run the residence-phase contract and full repository checks.
- Use Bun as the canonical installer and script runner; keep `bun.lock` and `package-lock.json` in parity with `package.json`, regenerating the npm lock with npm rather than hand-editing it.

Normal work should arrive through pull requests. Repository owners must keep
the platform-enforced `main` protections described in
[Repository administration](docs/REPOSITORY-ADMINISTRATION.md) active;
CODEOWNERS and this guide are advisory on their own.
