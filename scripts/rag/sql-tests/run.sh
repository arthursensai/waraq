#!/usr/bin/env bash
# Runs the RAG migration against a THROWAWAY local PostgreSQL (with pgvector)
# and executes the assertion scripts. Never touches Supabase.
#
# Needs: psql/createdb/dropdb on PATH and standard libpq env vars
# (PGHOST, PGPORT, PGUSER, PGPASSWORD) pointing at a superuser connection to
# a disposable server, e.g. `docker run -e POSTGRES_PASSWORD=pw pgvector/pgvector:pg16`.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
setup="${SETUP_SQL:-$here/../../seeds/rag_bge_m3_setup.sql}"
db="rag_sql_test_$$"
createdb "$db"
trap 'dropdb --if-exists "$db"' EXIT
run() { psql -X -q -v ON_ERROR_STOP=1 -d "$db" -f "$1"; }
run "$here/00_stubs.sql"
run "$setup"
run "$setup"   # the migration must be re-runnable
run "$here/10_claim.test.sql"
run "$here/20_rpc.test.sql"
echo "ALL SQL TESTS PASSED"
