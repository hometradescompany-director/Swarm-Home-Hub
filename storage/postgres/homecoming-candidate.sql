-- Candidate only. Install into a fresh Swarm-owned database, not Atlas.
BEGIN;
CREATE SCHEMA swarm_homecoming;
REVOKE ALL ON SCHEMA swarm_homecoming FROM PUBLIC;
SET LOCAL search_path = swarm_homecoming, pg_catalog;
CREATE TABLE journal_state (
  singleton boolean PRIMARY KEY CHECK (singleton),
  journal_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  total bigint NOT NULL CHECK (total BETWEEN 0 AND 9007199254740991)
);
INSERT INTO journal_state(singleton,total) VALUES (true, 0);
CREATE TABLE journal_event (
  position bigint PRIMARY KEY CHECK (position > 0),
  event_id text NOT NULL UNIQUE,
  residence_id text NOT NULL,
  habitat_id text NOT NULL,
  observed_at timestamptz NOT NULL CHECK (isfinite(observed_at)),
  event_type text NOT NULL CHECK (event_type IN ('swarm.residence.requested','swarm.residence.admitted','swarm.residence.rested','swarm.residence.ready','swarm.residence.departed','swarm.residence.rejected')),
  body jsonb NOT NULL
);
CREATE INDEX journal_residence_order ON journal_event (residence_id, position DESC);
CREATE INDEX journal_habitat_order ON journal_event (habitat_id, residence_id, position DESC);
CREATE TABLE delivery_state (
  singleton boolean PRIMARY KEY CHECK (singleton),
  owner_xid xid8,
  cursor_position bigint NOT NULL CHECK (cursor_position BETWEEN 0 AND 9007199254740991)
);
INSERT INTO delivery_state(singleton,cursor_position) VALUES (true, 0);
CREATE TABLE delivery_receipt (
  receipt_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source_event_id text NOT NULL REFERENCES journal_event(event_id),
  attempted_at timestamptz NOT NULL CHECK (isfinite(attempted_at)),
  outcome text NOT NULL CHECK (outcome IN ('delivered','failed')),
  body jsonb NOT NULL,
  CHECK (outcome <> 'delivered' OR (jsonb_typeof(body->'atlasRecordId') = 'string' AND length(btrim(body->>'atlasRecordId')) > 0) IS TRUE)
);
CREATE INDEX receipt_event_order ON delivery_receipt(source_event_id, receipt_id);

-- A global append lock deliberately favors correctness over write throughput.
-- READ COMMITTED is required; stronger isolation may abort and require retry.
CREATE FUNCTION append_event(p_body jsonb, p_check_previous boolean, p_expected text, p_capacity integer DEFAULT NULL)
RETURNS bigint LANGUAGE plpgsql SET search_path = swarm_homecoming, pg_catalog AS $$
DECLARE n bigint; prev journal_event%ROWTYPE; occupied bigint; observed timestamptz;
BEGIN
  IF jsonb_typeof(p_body) IS DISTINCT FROM 'object' OR p_check_previous IS NULL OR
     EXISTS (SELECT 1 FROM unnest(ARRAY['id','type','occurredAt','observedAt','actorRef','residenceId','agentIdentityRef','habitatId']) k WHERE jsonb_typeof(p_body->k) IS DISTINCT FROM 'string' OR btrim(p_body->>k) = '') OR
     jsonb_typeof(p_body->'evidenceReceiptIds') IS DISTINCT FROM 'array' OR
     EXISTS (SELECT 1 FROM jsonb_array_elements(p_body->'evidenceReceiptIds') e WHERE jsonb_typeof(e) <> 'string') OR
     (p_body ? 'previousEventId' AND jsonb_typeof(p_body->'previousEventId') NOT IN ('string','null')) THEN
    RAISE EXCEPTION 'invalid event envelope';
  END IF;
  observed := (p_body->>'observedAt')::timestamptz;
  IF NOT isfinite(observed) OR NOT isfinite((p_body->>'occurredAt')::timestamptz) THEN RAISE EXCEPTION 'invalid timestamp'; END IF;
  SELECT total INTO STRICT n FROM journal_state WHERE singleton FOR UPDATE;
  SELECT * INTO prev FROM journal_event WHERE residence_id = p_body->>'residenceId' ORDER BY position DESC LIMIT 1;
  IF prev.observed_at > observed THEN RAISE EXCEPTION 'observation moved backward'; END IF;
  IF p_check_previous AND prev.event_id IS DISTINCT FROM p_expected THEN RAISE EXCEPTION 'stale residence snapshot'; END IF;
  IF p_body ? 'previousEventId' AND (p_body->>'previousEventId') IS DISTINCT FROM prev.event_id THEN RAISE EXCEPTION 'event predecessor mismatch'; END IF;
  IF p_capacity IS NOT NULL THEN
    IF p_capacity < 1 OR p_body->>'type' <> 'swarm.residence.admitted' THEN RAISE EXCEPTION 'invalid capacity guard'; END IF;
    SELECT count(*) INTO occupied FROM (SELECT DISTINCT ON (residence_id) event_type FROM journal_event WHERE habitat_id = p_body->>'habitatId' ORDER BY residence_id, position DESC) latest
      WHERE event_type IN ('swarm.residence.admitted','swarm.residence.rested','swarm.residence.ready');
    IF occupied >= p_capacity THEN RAISE EXCEPTION 'habitat capacity reached'; END IF;
  END IF;
  INSERT INTO journal_event VALUES (n+1, p_body->>'id', p_body->>'residenceId', p_body->>'habitatId', observed, p_body->>'type', p_body || jsonb_build_object('previousEventId',prev.event_id));
  UPDATE journal_state SET total=n+1 WHERE singleton;
  RETURN n+1;
END $$;

-- One statement snapshot for total and bounded contiguous row set.
CREATE FUNCTION read_page(p_cursor bigint, p_limit integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path = swarm_homecoming, pg_catalog AS $$
DECLARE n bigint; s bigint; result jsonb;
BEGIN
  SELECT total INTO STRICT n FROM journal_state WHERE singleton;
  IF p_cursor IS NULL OR p_limit IS NULL OR p_cursor < 0 OR p_cursor > n OR p_limit NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'invalid journal page request'; END IF;
  s := CASE WHEN p_cursor=n THEN 0 ELSE p_cursor END;
  SELECT coalesce(jsonb_agg(body ORDER BY position),'[]'::jsonb) INTO result FROM (SELECT position, body FROM journal_event WHERE position>s AND position<=n ORDER BY position LIMIT p_limit) page;
  IF jsonb_array_length(result) <> least(p_limit,n-s) THEN RAISE EXCEPTION 'journal position gap'; END IF;
  RETURN jsonb_build_object('start',s,'total',n,'events',result);
END $$;

-- Qualification contract: a worker pins ONE database transaction and connection
-- across the sweep. NOWAIT refuses competing owners. Disconnect/rollback releases
-- ownership and discards uncommitted receipts/cursor; external ACK may need replay.
CREATE FUNCTION begin_sweep() RETURNS bigint LANGUAGE plpgsql SET search_path = swarm_homecoming, pg_catalog AS $$
DECLARE c bigint;
BEGIN
  SELECT cursor_position INTO STRICT c FROM delivery_state WHERE singleton FOR UPDATE NOWAIT;
  UPDATE delivery_state SET owner_xid=pg_current_xact_id() WHERE singleton;
  RETURN c;
END $$;

CREATE FUNCTION assert_sweep() RETURNS void LANGUAGE plpgsql SET search_path = swarm_homecoming, pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM delivery_state WHERE singleton AND owner_xid=pg_current_xact_id()) THEN RAISE EXCEPTION 'sweep not owned by this transaction'; END IF;
END $$;

CREATE FUNCTION append_receipt(p_body jsonb) RETURNS void LANGUAGE plpgsql SET search_path = swarm_homecoming, pg_catalog AS $$
BEGIN
  PERFORM assert_sweep();
  IF jsonb_typeof(p_body) IS DISTINCT FROM 'object' OR EXISTS (SELECT 1 FROM unnest(ARRAY['sourceEventId','attemptedAt','outcome']) k WHERE jsonb_typeof(p_body->k) IS DISTINCT FROM 'string') THEN RAISE EXCEPTION 'invalid receipt'; END IF;
  INSERT INTO delivery_receipt(source_event_id,attempted_at,outcome,body) VALUES (p_body->>'sourceEventId',(p_body->>'attemptedAt')::timestamptz,p_body->>'outcome',p_body);
END $$;

CREATE FUNCTION write_cursor(p_next bigint) RETURNS void LANGUAGE plpgsql SET search_path = swarm_homecoming, pg_catalog AS $$
BEGIN
  PERFORM assert_sweep();
  IF p_next IS NULL OR p_next < 0 OR p_next > (SELECT total FROM journal_state WHERE singleton) THEN RAISE EXCEPTION 'invalid cursor'; END IF;
  UPDATE delivery_state SET cursor_position=p_next WHERE singleton;
END $$;

-- No public grants or production role wiring in this candidate.
REVOKE ALL ON ALL TABLES IN SCHEMA swarm_homecoming FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA swarm_homecoming FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA swarm_homecoming FROM PUBLIC;
COMMIT;
