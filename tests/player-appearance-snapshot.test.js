import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { validatePlayerEligibilityImport } from '../scripts/validate-player-eligibility.mjs'

const roster = JSON.parse(await readFile(new URL('../data/player-roster.expected.json', import.meta.url), 'utf8'))
const snapshot = JSON.parse(await readFile(new URL('../data/player-ipl-appearances.cricsheet.json', import.meta.url), 'utf8'))
const review = JSON.parse(await readFile(new URL('../data/player-eligibility-review.json', import.meta.url), 'utf8'))

test('Cricsheet appearance snapshot exactly covers the 389-player roster by IDs', () => {
  assert.equal(snapshot.match_files, 1243)
  assert.equal(snapshot.expected_roster_records, 389)
  assert.equal(snapshot.matched_roster_records, roster.length)
  assert.equal(snapshot.unmatched_records.length, 0)
  assert.equal(snapshot.ambiguous_records.length, 0)
  assert.equal(snapshot.records.length, roster.length)

  const expected = new Map(roster.map(row => [row.id, row]))
  const seen = new Set()
  for (const record of snapshot.records) {
    const rosterRow = expected.get(record.id)
    assert.ok(rosterRow, `unexpected player ${record.id}`)
    assert.equal(seen.has(record.id), false, `duplicate player ${record.id}`)
    assert.equal(record.full_name, rosterRow.full_name)
    assert.equal(record.source_player_id.toLowerCase(), rosterRow.source_player_id.toLowerCase())
    assert.ok(Number.isInteger(record.ipl_appearances) && record.ipl_appearances >= 0)
    assert.equal(record.source, snapshot.source_url)
    assert.equal(record.meets_15_appearance_rule, record.ipl_appearances >= 15)
    seen.add(record.id)
  }
  assert.equal(seen.size, roster.length)
})

test('eligibility review manifest keeps unsupported fields pending and is not import-ready', () => {
  assert.equal(review.import_ready, false)
  assert.equal(review.complete_eligibility_records, 0)
  assert.equal(review.records.length, roster.length)
  for (const record of review.records) {
    assert.equal(record.nationality, null)
    assert.equal(record.is_overseas, null)
    assert.equal(record.is_wicketkeeper, null)
    assert.deepEqual(record.pending_review, ['nationality', 'is_overseas', 'is_wicketkeeper'])
    assert.match(record.review_notes.nationality, /^Pending:/)
    assert.match(record.review_notes.is_overseas, /^Pending:/)
    assert.match(record.review_notes.is_wicketkeeper, /^Pending:/)
    assert.equal(typeof record.ipl_appearances, 'number')
  }
  assert.throws(
    () => validatePlayerEligibilityImport(review.records, roster),
    /nationality is required/
  )
})
