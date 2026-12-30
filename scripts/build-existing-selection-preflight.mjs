import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validatePlayerEligibilityImport } from './validate-player-eligibility.mjs'

const sqlString = (value) => `'${String(value).replaceAll("'", "''")}'`

/** Generate a read-only SQL preflight for existing selections using the reviewed import facts. */
export function buildExistingSelectionPreflightSql(records, expectedRoster, now = new Date()) {
  const players = validatePlayerEligibilityImport(records, expectedRoster, now)
  const rows = players.map((player) => (
    `    (${sqlString(player.id)}::uuid, ${player.ipl_appearances}, ${player.is_overseas}, ${player.is_wicketkeeper})`
  ))

  return `-- Read-only compatibility check. Run before the eligibility migrations.
-- Facts come from the locally validated 389-player import; no player rows are changed.
DO $selection_preflight$
DECLARE
  v_bad_count integer;
  v_examples text;
BEGIN
  WITH reviewed_players(id, ipl_appearances, is_overseas, is_wicketkeeper) AS (
    VALUES
${rows.join(',\n')}
  ), bad AS (
    SELECT r.room_code, s.user_id, s.player_id, 'missing reviewed player' AS reason
    FROM public.team_selections AS s
    JOIN public.rooms AS r ON r.id = s.room_id
    LEFT JOIN reviewed_players AS p ON p.id = s.player_id
    WHERE p.id IS NULL
    UNION ALL
    SELECT r.room_code, s.user_id, s.player_id, 'fewer than 15 appearances' AS reason
    FROM public.team_selections AS s
    JOIN public.rooms AS r ON r.id = s.room_id
    JOIN reviewed_players AS p ON p.id = s.player_id
    WHERE p.ipl_appearances < 15
  )
  SELECT count(*)::integer, pg_catalog.string_agg(
    pg_catalog.format('%s user %s player %s: %s', room_code, user_id, player_id, reason), '; '
  ) INTO v_bad_count, v_examples FROM bad;
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'Existing-selection preflight failed: % selected rows violate the player/appearance rule. %', v_bad_count, v_examples;
  END IF;

  WITH reviewed_players(id, ipl_appearances, is_overseas, is_wicketkeeper) AS (
    VALUES
${rows.join(',\n')}
  ), over_limit AS (
    SELECT r.room_code, s.user_id, count(*) FILTER (WHERE p.is_overseas)::integer AS overseas_count
    FROM public.team_selections AS s
    JOIN public.rooms AS r ON r.id = s.room_id
    JOIN reviewed_players AS p ON p.id = s.player_id
    GROUP BY r.room_code, s.room_id, s.user_id
    HAVING count(*) FILTER (WHERE p.is_overseas) > 4
  )
  SELECT count(*)::integer, pg_catalog.string_agg(
    pg_catalog.format('%s user %s has %s overseas selections', room_code, user_id, overseas_count), '; '
  ) INTO v_bad_count, v_examples FROM over_limit;
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'Existing-selection preflight failed: overseas cap exceeded. %', v_examples;
  END IF;

  WITH reviewed_players(id, ipl_appearances, is_overseas, is_wicketkeeper) AS (
    VALUES
${rows.join(',\n')}
  ), invalid_xi AS (
    SELECT r.room_code, s.user_id, count(*) AS regular_count,
      count(*) FILTER (WHERE p.is_wicketkeeper) AS wicketkeeper_count
    FROM public.team_selections AS s
    JOIN public.rooms AS r ON r.id = s.room_id
    JOIN reviewed_players AS p ON p.id = s.player_id
    WHERE s.selection_type = 'regular'
    GROUP BY r.room_code, r.id, s.user_id
    HAVING count(*) = 11 AND count(*) FILTER (WHERE p.is_wicketkeeper) = 0
  )
  SELECT count(*)::integer, pg_catalog.string_agg(
    pg_catalog.format('%s user %s has 11 regular picks and no wicketkeeper', room_code, user_id), '; '
  ) INTO v_bad_count, v_examples FROM invalid_xi;
  IF v_bad_count > 0 THEN
    RAISE EXCEPTION 'Existing-selection preflight failed: completed regular XI is missing a wicketkeeper. %', v_examples;
  END IF;
END;
$selection_preflight$;
`
}

async function main() {
  const [, , importPath = 'data/player-eligibility.import.json', rosterPath = 'data/player-roster.expected.json'] = process.argv
  const records = JSON.parse(await readFile(importPath, 'utf8'))
  const roster = JSON.parse(await readFile(rosterPath, 'utf8'))
  process.stdout.write(buildExistingSelectionPreflightSql(records, roster))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(`Existing-selection preflight generation rejected: ${error.message}`)
    process.exitCode = 1
  })
}
