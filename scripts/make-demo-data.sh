#!/usr/bin/env bash
# Builds the sample data the app shows at ?demo: a throwaway local Postgres,
# every migration, supabase/demo/seed.sql, then every table and view saved to
# apps/web/src/demo/data.json. Nothing here touches a real Supabase project.
#
#   scripts/make-demo-data.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PGBIN="${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1)}"
PORT="${DEMO_PG_PORT:-54331}"
OUT="${ROOT}/apps/web/src/demo/data.json"

WORK="$(mktemp -d)"
RUN=()
if [[ "$(id -u)" == "0" ]]; then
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
  -o "-p ${PORT} -k ${WORK} -c listen_addresses='' -c timezone=UTC" start >/dev/null
PSQL=(psql -X -q -v ON_ERROR_STOP=1 -h "${WORK}" -p "${PORT}" -U postgres)
"${PSQL[@]}" -d postgres -c "create database fyba_demo" >/dev/null
"${PSQL[@]}" -d fyba_demo -f "${ROOT}/supabase/tests/00_local_supabase_stub.sql" >/dev/null
for migration in "${ROOT}"/supabase/migrations/*.sql; do
  "${PSQL[@]}" -d fyba_demo -f "${migration}" >/dev/null
done
"${PSQL[@]}" -d fyba_demo -f "${ROOT}/supabase/demo/seed.sql" >/dev/null

mkdir -p "$(dirname "${OUT}")"
"${PSQL[@]}" -d fyba_demo -At <<'SQL' > "${OUT}"
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}', false) \g /dev/null
create function pg_temp.rows_of(p_name text) returns json language plpgsql as $f$
declare r json;
begin
  execute format('select coalesce(json_agg(t), ''[]'') from public.%I t', p_name) into r;
  return r;
end $f$;
with names as (
  select c.relname as name
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'v')
), org as (select id from public.organizations limit 1)
select json_build_object(
  'generated_at', now(),
  'user', json_build_object('id', 'd0000000-0000-4000-8000-000000000001', 'email', 'you@fyba.demo'),
  'tables', (select json_object_agg(name, pg_temp.rows_of(name)) from names where name not in ('audit_log')),
  'rpc', json_build_object(
    'artist_balances', (select coalesce(json_agg(b), '[]') from public.artist_balances((select id from org)) b),
    'mission_leaderboard', (select coalesce(json_agg(l), '[]') from public.mission_leaderboard((select id from org)) l),
    'stats_overview', (select to_json(public.stats_overview((select id from org))))
  )
);
SQL
echo "Wrote ${OUT} ($(wc -c < "${OUT}") bytes)"
