#!/usr/bin/env bash
# Runs the database tests against a throwaway local Postgres (16+), then
# deletes it. Nothing here touches a real Supabase project.
#
#   scripts/test-db.sh            # all migrations + all tests
#   PGBIN=/path/to/bin scripts/test-db.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1)}"
PORT="${TEST_PG_PORT:-54329}"

if [[ -z "${PGBIN}" || ! -x "${PGBIN}/initdb" ]]; then
  echo "Postgres 16+ server binaries not found. Set PGBIN to the folder holding initdb." >&2
  exit 1
fi

WORK="$(mktemp -d)"
RUN=()
if [[ "$(id -u)" == "0" ]]; then
  # initdb refuses to run as root; use the postgres system user instead.
  chown postgres "${WORK}"
  RUN=(runuser -u postgres --)
fi

cleanup() {
  "${RUN[@]}" "${PGBIN}/pg_ctl" -D "${WORK}/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "${WORK}"
}
trap cleanup EXIT

"${RUN[@]}" "${PGBIN}/initdb" -D "${WORK}/data" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null
"${RUN[@]}" "${PGBIN}/pg_ctl" -D "${WORK}/data" -l "${WORK}/server.log" -w \
  -o "-p ${PORT} -k ${WORK} -c listen_addresses=''" start >/dev/null

PSQL=(psql -X -q -v ON_ERROR_STOP=1 -h "${WORK}" -p "${PORT}" -U postgres)
"${PSQL[@]}" -d postgres -c "create database fyba_test" >/dev/null

echo "== Supabase stand-in"
"${PSQL[@]}" -d fyba_test -f "${ROOT}/supabase/tests/00_local_supabase_stub.sql" >/dev/null

for migration in "${ROOT}"/supabase/migrations/*.sql; do
  echo "== Migration $(basename "${migration}")"
  "${PSQL[@]}" -d fyba_test -f "${migration}" >/dev/null
done

status=0
for test_file in "${ROOT}"/supabase/tests/*.test.sql; do
  echo "== Tests $(basename "${test_file}")"
  # Results arrive as notices on stderr; query output is discarded.
  # pipefail (set above) makes a psql failure fail this pipeline.
  if ! "${PSQL[@]}" -d fyba_test -o /dev/null -f "${test_file}" 2>&1 \
      | sed -E 's/^psql:[^ ]+ (NOTICE|WARNING|ERROR): +/\1: /; s/^NOTICE: //'; then
    status=1
  fi
done

if [[ "${status}" != "0" ]]; then
  echo "Database tests FAILED" >&2
  exit 1
fi
echo "Database tests passed"
