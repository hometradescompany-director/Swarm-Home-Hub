# NewBook federation receiver audit

Companion to [issue #502](https://github.com/hometradescompany-director/Swarm-Home-Hub/issues/502) and the [NewBook runtime evidence](https://github.com/hometradescompany-director/Swarm-Home-Hub/pull/541). The notebook ran Swarm commit `d41c4fdc340af6cf43f492110f74ccc53baffcd5`. The Atlas source review used canonical main at `0eb4818fc90882ef74ea210bb73626ef4adbcba1`. This review used repository source and isolated tests. Live delivery, deployed grants and database state remain unverified.

## What runs on the notebook

The compiled playable entry point routes `/swarm-home` into the web transport. Its work handler returns a refusal with the incoming correlation ID for every valid work kind. With federation credentials configured, that refusal produces HTTP 202 with `accepted: false`. With ingress unconfigured, the route returns 503. The observed `/play/health` receipt proves the local process is healthy. The verification-host gates require independent observations.

| Gate | Source and test evidence | Open evidence |
| --- | --- | --- |
| Ingress authentication and framing | Swarm checks the configured bearer before dispatch. Tests cover 401 for missing or invalid credentials, unconfigured ingress, malformed envelopes and handler refusal. | Observe the expected 401 on the intended verification host with ingress configured. The playable mutation-token check is a separate surface. |
| Durable acceptance | The shared transport can return 202 for either acceptance or refusal. The notebook entry point wires the refusing handler and an in-memory journal. | A durable work receipt on an admitting host, readable after restart, with its request identity and outcome. |
| Replay | The Swarm result reporter derives a stable result ID from the request ID. Atlas source scopes its deduplication key to client and event ID, and the repository migration defines a unique index. A gateway route test exercises duplicate delivery with a database double. | Verify the deployed migration and one stored result after replay. Verify inbound work replay independently of result replay. |
| Result delivery | The reporter posts a correlated `swarm.work.result` to Atlas `POST /api/public/v1/events`. The receiver authenticates the gateway client, authorizes event observation and inserts the event before acknowledging it, or acknowledges an existing row. Its normal success status is 200. Reporter tests use injected fetch. The playable handler does not invoke the reporter. | One admitted request, its result and an independently read-back Atlas record. Verify the intended client is restricted to the required result event. |
| Revocation | The Atlas gateway checks token revocation during authentication. Swarm ingress uses its separately configured shared credential. | An authorized test credential lifecycle on each relevant edge, including refusal after revocation or rotation. A test on one edge cannot qualify the other. |

## Evidence and reproduction

The Swarm audit ran the two existing suites below on the pinned checkout with Node 24.22.3 and the available Vitest 4.1.11 binary. Both files passed, 13 tests in total. Atlas receiver and migration findings are source-reviewed. Its tests were inspected only.

```sh
node_modules/.bin/vitest run tests/atlas-federation.test.ts tests/atlas-work-result.test.ts
```

Swarm sources: [playable wiring](../../scripts/play.mjs), [ingress](../../src/platform/atlas-federation-transport.ts), [result reporter](../../src/integrations/atlas/work-result.ts), [handoff contract](../ATLAS_WORK_FEDERATION.md).

Atlas reviewer references at the pinned revision: `src/routes/api/public/v1/events.ts`, `src/modules/gateway/lib/event-ingest.ts`, `src/modules/gateway/lib/pipeline.server.ts`, `src/modules/gateway/__tests__/forge-event-route.test.ts`, and `supabase/migrations/20260625201701_58000268-d8bc-405a-be6e-eca82e786a6d.sql`. The route suite covers a different event family. A Swarm-specific end-to-end result needs its own evidence.

## Next scoped change

Bring the existing reporter and canonical receiver together in an offline contract test with disposable state. Exercise a correlated first delivery, identical replay and revoked test credential. Require the same nonempty Atlas record ID across the first two responses and one stored result. Keep durable inbound work acceptance as a separate gate. The notebook loopback policy and live federation settings are outside this audit.
