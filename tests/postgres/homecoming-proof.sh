#!/usr/bin/env bash
set -euo pipefail
# Requires a disposable database and explicit opt-in; never point at production.
: "${SWARM_DISPOSABLE_DB:?set disposable database name}"
[[ "$SWARM_DISPOSABLE_DB" == swarm_homecoming_fixture_* ]] || exit 2
export PGDATABASE="$SWARM_DISPOSABLE_DB"
psql -X -v ON_ERROR_STOP=1 -f storage/postgres/homecoming-candidate.sql
psql -X -v ON_ERROR_STOP=1 -f tests/postgres/homecoming-proof.sql
log=$(mktemp)
trap 'rm -f "$log"' EXIT
# Two independent sessions; wait for owner to announce acquisition.
psql -X -v ON_ERROR_STOP=1 -At >"$log" 2>&1 <<'SQL' &
BEGIN;
SELECT swarm_homecoming.begin_sweep();
\echo OWNER_ACQUIRED
SELECT pg_sleep(5);
ROLLBACK;
SQL
owner=$!
for ((i=0;i<100;i++)); do grep -q OWNER_ACQUIRED "$log" && break; sleep 0.05; done
grep -q OWNER_ACQUIRED "$log"
if output=$(psql -X -v ON_ERROR_STOP=1 -c 'SELECT swarm_homecoming.begin_sweep()' 2>&1); then echo 'competing sweep accepted'; exit 1; fi
[[ "$output" == *'could not obtain lock'* ]]
wait "$owner"
[[ $(psql -X -At -v ON_ERROR_STOP=1 -c 'SELECT swarm_homecoming.begin_sweep()') == 1 ]]
[[ $(psql -X -At -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM swarm_homecoming.delivery_receipt') == 1 ]]
echo 'POSTGRES CANDIDATE PROOF PASSED: append, paging, receipts, rollback, competing sessions, reconnect'
