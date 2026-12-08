#!/usr/bin/env bash
# Proves the double-booking guard under real concurrency: two connections book the same
# time at once, and exactly one wins. Needs a database with the migrations applied that
# you can write to (it creates its own throwaway business and removes it afterwards).
# Usage: DATABASE_URL=postgres://... scripts/test-booking-race.sh
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to an admin connection string}"
T=$(cat /proc/sys/kernel/random/uuid); S=$(cat /proc/sys/kernel/random/uuid); V=$(cat /proc/sys/kernel/random/uuid)
cleanup() { psql "$DATABASE_URL" -qX -c "delete from public.tenants where id = '$T'" >/dev/null; }
trap cleanup EXIT
psql "$DATABASE_URL" -qX -v ON_ERROR_STOP=1 <<SQL
insert into public.tenants (id, name, slug) values ('$T', 'Race test', 'race-$RANDOM$RANDOM');
insert into public.sites (id, tenant_id, name, slug, status) values ('$S', '$T', 'Race', 'race-site-$RANDOM$RANDOM', 'live');
insert into public.services (id, tenant_id, name, duration_min) values ('$V', '$T', 'Mow', 60);
insert into public.availability_rules (tenant_id, weekday, start_time, end_time) select '$T', d, '09:00', '17:00' from generate_series(1, 7) d;
SQL
AT="(((now() at time zone 'America/Boise')::date + 5) + time '10:00') at time zone 'America/Boise'"
book() {
  psql "$DATABASE_URL" -qXt -c "begin" \
    -c "select public.site_book('$S', '$V', $AT, 'Racer $1', null, '+1208555030$1', null, null, false, repeat('$1', 64), null) is not null" \
    -c "select pg_sleep(2)" -c "commit" 2>&1 || true
}
book 1 > /tmp/race1.out & sleep 0.3; book 2 > /tmp/race2.out & wait
n=$(psql "$DATABASE_URL" -qXtA -c "select count(*) from public.appointments where tenant_id = '$T' and status = 'scheduled'")
grep -h "slot taken" /tmp/race1.out /tmp/race2.out >/dev/null || { echo "FAIL: neither booking was refused"; exit 1; }
[[ "$n" == "1" ]] || { echo "FAIL: expected exactly 1 appointment, got $n"; exit 1; }
echo "BOOKING RACE CHECK PASSED (two at once, exactly one booked)"
