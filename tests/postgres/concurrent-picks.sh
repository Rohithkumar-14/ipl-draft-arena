#!/usr/bin/env bash
set -euo pipefail

# This script is invoked only by the PostgreSQL workflow with a hard-coded
# loopback host and disposable database. It does not read .env files or URLs.
if [[ "${PGHOST:-}" != "127.0.0.1" || "${PGDATABASE:-}" != "ipl_draft_arena_test" ]]; then
  echo "Refusing to run concurrency checks outside the disposable loopback database." >&2
  exit 2
fi

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

# Hold the room row briefly so both psql clients reach the RPC concurrently
# and contend on the same serialization lock.
psql -X -v ON_ERROR_STOP=1 -qAt -c \
  "BEGIN; SELECT id FROM public.rooms WHERE id = '20000000-0000-4000-8000-000000000005' FOR UPDATE; SELECT 'ROOM_LOCK_ACQUIRED'; SELECT pg_sleep(2); COMMIT;" \
  >"$tmp_dir/lock.log" 2>&1 &
lock_pid=$!

lock_ready=0
for _ in $(seq 1 100); do
  if grep -q 'ROOM_LOCK_ACQUIRED' "$tmp_dir/lock.log" 2>/dev/null; then
    lock_ready=1
    break
  fi
  sleep 0.05
done
if [[ "$lock_ready" != 1 ]]; then
  echo "Failed to establish the room-lock concurrency barrier." >&2
  cat "$tmp_dir/lock.log" >&2
  exit 1
fi

run_pick() {
  local user_id="$1"
  local player_id="$2"
  local status_file="$3"
  if psql -X -v ON_ERROR_STOP=1 -qAt -c \
    "BEGIN; SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claim.sub', '${user_id}', true); SELECT public.select_draft_player_with_position_in_room('20000000-0000-4000-8000-000000000005'::uuid, '${player_id}'::uuid, 1::smallint, 'shift'); COMMIT;" \
    >"${status_file}.log" 2>&1; then
    printf '0' >"$status_file"
  else
    local status=$?
    printf '%s' "$status" >"$status_file"
  fi
}

run_pick '00000000-0000-4000-8000-000000000003' '10000000-0000-4000-8000-000000000057' "$tmp_dir/first" &
first_pid=$!
run_pick '00000000-0000-4000-8000-000000000003' '10000000-0000-4000-8000-000000000058' "$tmp_dir/second" &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
wait "$lock_pid"

first_status="$(cat "$tmp_dir/first")"
second_status="$(cat "$tmp_dir/second")"
if [[ ( "$first_status" == 0 && "$second_status" == 0 ) || ( "$first_status" != 0 && "$second_status" != 0 ) ]]; then
  echo "Expected exactly one concurrent pick to commit; statuses were $first_status and $second_status." >&2
  cat "$tmp_dir/first.log" "$tmp_dir/second.log" >&2
  exit 1
fi

result="$(psql -X -v ON_ERROR_STOP=1 -qAt -c \
  "SELECT (count(*) = 1 AND (SELECT current_turn_user_id = '00000000-0000-4000-8000-000000000004' FROM public.rooms WHERE id = '20000000-0000-4000-8000-000000000005'))::text FROM public.team_selections WHERE room_id = '20000000-0000-4000-8000-000000000005';")"
if [[ "$result" != "true" ]]; then
  echo "Concurrent room state was not serialized correctly (query returned: $result)." >&2
  exit 1
fi

echo "Concurrent draft picks serialized: one selection committed, turn moved to the opponent."
