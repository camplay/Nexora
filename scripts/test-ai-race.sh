#!/usr/bin/env bash
# Proves AI credits can't be spent twice under real concurrency: 10 connections reserve
# credits for the same business at once, with enough credits for exactly 2 requests.
# Exactly 2 must succeed. Needs a database with the migrations applied that you can write
# to (it creates its own throwaway business and user and removes them afterwards).
# Usage: DATABASE_URL=postgres://... scripts/test-ai-race.sh
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to an admin connection string}"
T=$(cat /proc/sys/kernel/random/uuid); U=$(cat /proc/sys/kernel/random/uuid)
cleanup() {
  psql "$DATABASE_URL" -qX -c "delete from public.tenants where id = '$T'" -c "delete from auth.users where id = '$U'" >/dev/null
  rm -f /tmp/ai-race-*.out
}
trap cleanup EXIT
psql "$DATABASE_URL" -qX -v ON_ERROR_STOP=1 <<SQL
insert into auth.users (id, email) values ('$U', 'race-$RANDOM$RANDOM@nexora.test');
insert into public.tenants (id, name, slug) values ('$T', 'AI race test', 'ai-race-$RANDOM$RANDOM');
insert into public.tenant_members (tenant_id, user_id, role) values ('$T', '$U', 'owner');
-- 6,000 units: each request below holds 3,000 (1,000 Sonnet output tokens x \$10/M x 3 / 10).
insert into public.ai_credit_lots (tenant_id, source, units_granted, units_left, expires_at, note)
  values ('$T', 'adjustment', 6000, 6000, now() + interval '1 day', 'race test');
SQL
reserve() {
  psql "$DATABASE_URL" -qXtA \
    -c "begin" \
    -c "select set_config('request.jwt.claims', json_build_object('sub', '$U', 'role', 'authenticated')::text, true)" \
    -c "set local role authenticated" \
    -c "select public.ai_reserve('$T', 'field_rewrite', 'claude-sonnet-5-5', 0, 1000) ->> 'ok'" \
    -c "select pg_sleep(1)" -c "commit" 2>&1 || true
}
for i in $(seq 1 10); do reserve > "/tmp/ai-race-$i.out" & done
wait
ok=$(cat /tmp/ai-race-*.out | grep -cx true || true)
held=$(psql "$DATABASE_URL" -qXtA -c "select held_units from public.ai_wallets where tenant_id = '$T'")
[[ "$ok" == "2" ]] || { echo "FAIL: expected exactly 2 reservations, got $ok"; cat /tmp/ai-race-*.out; exit 1; }
[[ "$held" == "6000" ]] || { echo "FAIL: expected 6000 units held, got $held"; exit 1; }
echo "AI CREDIT RACE CHECK PASSED (10 at once, credits for 2, exactly 2 reserved)"
