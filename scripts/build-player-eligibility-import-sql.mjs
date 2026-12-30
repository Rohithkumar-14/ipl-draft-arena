import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { validatePlayerEligibilityImport } from './validate-player-eligibility.mjs'

const sqlString = (value) => `'${String(value).replaceAll("'", "''")}'`

/** Build a reviewed, roster-bound SQL data import. This function never executes SQL. */
export function buildPlayerEligibilityImportSql(records, expectedRoster, now = new Date()) {
  const normalized = validatePlayerEligibilityImport(records, expectedRoster, now)
  const rosterById = new Map(expectedRoster.map((row) => [row.id.toLowerCase(), row]))
  const values = normalized.map((row) => {
    const roster = rosterById.get(row.id.toLowerCase())
    return `    (${sqlString(row.id)}::uuid, ${sqlString(row.full_name)}, ${sqlString(roster.source_player_id)}, ${sqlString(row.nationality)}, ${row.ipl_appearances}, ${row.is_overseas}, ${row.is_wicketkeeper}, ${row.is_overseas_season}, ${sqlString(row.overseas_classification_status)}, ${sqlString(row.overseas_classification_source_url)}, ${sqlString(row.overseas_classification_evidence)}, ${sqlString(JSON.stringify(row.eligibility_sources))}::jsonb, ${sqlString(JSON.stringify(row.eligibility_confidence))}::jsonb, ${sqlString(row.eligibility_verified_at)}::timestamptz)`
  })

  return `-- Generated from reviewed player facts and an exact roster snapshot.
-- This file is SQL text only. Review source pages and target schema before any authorized import.
BEGIN;
DO $eligibility_import$
DECLARE
  v_updated integer;
BEGIN
  UPDATE public.players AS p
  SET nationality = v.nationality,
      ipl_appearances = v.ipl_appearances,
      is_overseas = v.is_overseas,
      is_wicketkeeper = v.is_wicketkeeper,
      is_overseas_season = v.is_overseas_season,
      overseas_classification_status = v.overseas_classification_status,
      overseas_classification_source_url = v.overseas_classification_source_url,
      overseas_classification_evidence = v.overseas_classification_evidence,
      eligibility_sources = v.eligibility_sources,
      eligibility_confidence = v.eligibility_confidence,
      eligibility_verified_at = v.eligibility_verified_at
  FROM (VALUES
${values.join(',\n')}
  ) AS v(id, full_name, source_player_id, nationality, ipl_appearances, is_overseas, is_wicketkeeper, is_overseas_season, overseas_classification_status, overseas_classification_source_url, overseas_classification_evidence, eligibility_sources, eligibility_confidence, eligibility_verified_at)
  WHERE p.id = v.id
    AND p.full_name = v.full_name
    AND p.source_player_id = v.source_player_id;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated <> ${normalized.length} THEN
    RAISE EXCEPTION 'Eligibility import matched % players; expected ${normalized.length}', v_updated;
  END IF;
END;
$eligibility_import$;
COMMIT;
`
}

async function main() {
  const [, , inputPath, rosterPath = 'data/player-roster.expected.json', outputPath] = process.argv
  if (!inputPath || inputPath === '--help') {
    console.log('Usage: node scripts/build-player-eligibility-import-sql.mjs <reviewed-import.json> [expected-roster.json] [output.sql]')
    console.log('Builds SQL text only. It never connects to or executes SQL against Supabase.')
    return
  }
  const records = JSON.parse(await readFile(inputPath, 'utf8'))
  const roster = JSON.parse(await readFile(rosterPath, 'utf8'))
  const sql = buildPlayerEligibilityImportSql(records, roster)
  if (outputPath) await writeFile(outputPath, sql, 'utf8')
  else process.stdout.write(sql)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(`Eligibility SQL generation rejected: ${error.message}`)
    process.exitCode = 1
  })
}
