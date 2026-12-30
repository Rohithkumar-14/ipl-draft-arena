import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { validateEvidence } from '../scripts/validate-player-eligibility-evidence.mjs'
import { classifyNationality, normalizeNationality } from '../scripts/nationality-policy.mjs'

const evidence = JSON.parse(await readFile(new URL('../data/player-eligibility-evidence.json', import.meta.url), 'utf8'))
const roster = JSON.parse(await readFile(new URL('../data/player-roster.expected.json', import.meta.url), 'utf8'))
const appearance = JSON.parse(await readFile(new URL('../data/player-ipl-appearances.cricsheet.json', import.meta.url), 'utf8'))

test('evidence exactly covers stable roster IDs and preserves Cricsheet appearance counts', () => {
  const counts = validateEvidence(evidence, roster, appearance)
  assert.equal(evidence.records.length, 389)
  assert.deepEqual(counts, {
    nationality: { verified: 389, pending: 0 },
    is_overseas: { verified: 389, pending: 0 },
    is_wicketkeeper: { verified: 389, pending: 0 },
    ipl_appearances: { verified: 389, pending: 0 },
    latest_ipl_season: { verified: 16, pending: 373 },
  })
  assert.equal(evidence.summary.latest_ipl_season_counts.verified, 16)
  assert.equal(evidence.import_ready, true)
})

test('all overseas values follow the independent Arena nationality policy', () => {
  for (const record of evidence.records) {
    const nationality = record.fields.nationality
    const overseas = record.fields.is_overseas
    assert.equal(overseas.status, 'verified')
    assert.equal(nationality.normalized_value, normalizeNationality(nationality.value))
    assert.equal(overseas.value, classifyNationality(nationality.value))
    assert.match(overseas.source_type, /Nationality-based Arena policy/)
    assert.ok(overseas.source_url)
  }
  const raghuvanshi = evidence.records.find((record) => record.source_player_id === 'd7017798')
  assert.equal(raghuvanshi.fields.is_overseas.value, false)
  assert.equal(raghuvanshi.fields.is_overseas.latest_ipl_season_status, 'verified')
})

test('pending season facts remain null independently of verified classification', () => {
  const copy = structuredClone(evidence)
  const row = copy.records.find((record) => record.fields.is_overseas.latest_ipl_season_status === 'pending')
  row.fields.is_overseas.latest_ipl_season = 2024
  assert.throws(() => validateEvidence(copy, roster, appearance), /pending latest IPL season evidence must remain null/)
  const claimedSeason = structuredClone(evidence)
  const pending = claimedSeason.records.find((record) => record.fields.is_overseas.latest_ipl_season_status === 'pending')
  pending.fields.is_overseas.latest_ipl_season = 2024
  assert.throws(() => validateEvidence(claimedSeason, roster, appearance), /pending latest IPL season evidence must remain null/)
  assert.equal(evidence.import_ready, true)
})

test('missing, unknown or inconsistent nationality policy inputs fail validation', () => {
  assert.equal(classifyNationality('India'), false)
  assert.equal(classifyNationality('United States'), true)
  assert.equal(normalizeNationality('USA'), 'United States of America')
  assert.equal(classifyNationality('Overseas'), null)
  const missing = structuredClone(evidence)
  missing.records[0].fields.nationality.value = 'Overseas'
  assert.throws(() => validateEvidence(missing, roster, appearance), /not recognized by the Arena policy/)
  const conflict = structuredClone(evidence)
  conflict.records[0].fields.is_overseas.value = !conflict.records[0].fields.is_overseas.value
  assert.throws(() => validateEvidence(conflict, roster, appearance), /conflicts with the Arena nationality policy/)
})

test('verified facts require a source URL, source type, evidence and confidence', () => {
  const copy = structuredClone(evidence)
  copy.records[0].fields.nationality.source_url = null
  assert.throws(() => validateEvidence(copy, roster, appearance), /verified nationality needs a valid source URL/)
  const noEvidence = structuredClone(evidence)
  noEvidence.records[0].fields.nationality.evidence = ''
  assert.throws(() => validateEvidence(noEvidence, roster, appearance), /needs source type and evidence text/)
})

test('duplicate IDs, changed roster identity and changed appearance counts fail validation', () => {
  const duplicate = structuredClone(evidence)
  duplicate.records[1].id = duplicate.records[0].id
  assert.throws(() => validateEvidence(duplicate, roster, appearance), /duplicate player ID/)
  const wrongName = structuredClone(evidence)
  wrongName.records[0].full_name = 'Different Player'
  assert.throws(() => validateEvidence(wrongName, roster, appearance), /player name differs/)
  const wrongCount = structuredClone(evidence)
  wrongCount.records[0].fields.ipl_appearances.value++
  assert.throws(() => validateEvidence(wrongCount, roster, appearance), /appearance count differs/)
})

test('role and nationality conflicts are resolved with explicit evidence and policy', () => {
  const conflicts = evidence.conflicts
  assert.equal(conflicts.length, 7)
  assert.equal(conflicts.filter((item) => item.status === 'resolved').length, 7)
  assert.deepEqual(conflicts.filter((item) => item.status === 'pending').map((item) => item.player), [])
  const wiese = evidence.records.find((record) => record.full_name === 'D Wiese')
  assert.equal(wiese.fields.nationality.status, 'verified')
  assert.equal(wiese.fields.nationality.value, 'Namibia')
  assert.equal(wiese.fields.nationality.confidence, 'high')
})

test('conflict records require public source URLs and a resolution for resolved conflicts', () => {
  const missingResolution = structuredClone(evidence)
  delete missingResolution.conflicts[0].resolution
  assert.throws(() => validateEvidence(missingResolution, roster, appearance), /needs a documented resolution/)

  const credentialUrl = structuredClone(evidence)
  credentialUrl.conflicts[0].source_urls[0] = 'https://name:password@example.org/source'
  assert.throws(() => validateEvidence(credentialUrl, roster, appearance), /invalid source URL/)
})
