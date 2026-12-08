\set ON_ERROR_STOP on
SET search_path = swarm_homecoming, pg_catalog;
CREATE FUNCTION pg_temp.ev(i text, r text, t text DEFAULT 'swarm.residence.admitted') RETURNS jsonb LANGUAGE sql AS $$ SELECT jsonb_build_object('id',i,'residenceId',r,'habitatId','synthetic-habitat','type',t,'occurredAt','2026-01-01T00:00:00Z','observedAt','2026-01-01T00:00:00Z','actorRef','fixture','agentIdentityRef','fixture-agent','evidenceReceiptIds','[]'::jsonb) $$;
SELECT append_event(pg_temp.ev('e1','r1'),true,NULL,2);
DO $$ BEGIN
  BEGIN PERFORM append_event(pg_temp.ev('e1','r2'),true,NULL,2); RAISE EXCEPTION 'duplicate accepted'; EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN PERFORM append_event(pg_temp.ev('stale','r1'),true,NULL); RAISE EXCEPTION 'stale accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'stale residence snapshot' THEN RAISE; END IF; END;
  IF (read_page(0,1)->>'total')::int <> 1 THEN RAISE EXCEPTION 'rollback gap'; END IF;
END $$;
SELECT append_event(pg_temp.ev('e2','r2'),true,NULL,2);
DO $$ BEGIN
  BEGIN PERFORM append_event(pg_temp.ev('e3','r3'),true,NULL,2); RAISE EXCEPTION 'capacity exceeded'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'habitat capacity reached' THEN RAISE; END IF; END;
  IF read_page(1,1)#>>'{events,0,id}' <> 'e2' OR read_page(2,1)#>>'{events,0,id}' <> 'e1' THEN RAISE EXCEPTION 'paging mismatch'; END IF;
  BEGIN PERFORM write_cursor(1); RAISE EXCEPTION 'unowned write accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'sweep not owned by this transaction' THEN RAISE; END IF; END;
END $$;
BEGIN;
SELECT begin_sweep();
SELECT append_receipt('{"sourceEventId":"e1","attemptedAt":"2026-01-01T00:00:00Z","outcome":"delivered","atlasRecordId":"synthetic-ack"}');
SELECT write_cursor(1);
ROLLBACK;
DO $$ BEGIN IF (SELECT count(*) FROM delivery_receipt) <> 0 OR (SELECT cursor_position FROM delivery_state) <> 0 THEN RAISE EXCEPTION 'rollback persisted'; END IF; END $$;
BEGIN;
SELECT begin_sweep();
SELECT append_receipt('{"sourceEventId":"e1","attemptedAt":"2026-01-01T00:00:00Z","outcome":"delivered","atlasRecordId":"synthetic-ack"}');
SELECT write_cursor(1);
COMMIT;
DO $$ BEGIN
  IF (SELECT count(*) FROM delivery_receipt) <> 1 OR (SELECT cursor_position FROM delivery_state) <> 1 THEN RAISE EXCEPTION 'commit lost'; END IF;
  BEGIN PERFORM write_cursor(2); RAISE EXCEPTION 'stale owner accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'sweep not owned by this transaction' THEN RAISE; END IF; END;
END $$;
