import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { validateEvidence } from '../scripts/validate-player-eligibility-evidence.mjs'

const evidence = JSON.parse(await readFile(new URL('../data/player-eligibility-evidence.json', import.meta.url), 'utf8'))
const roster = JSON.parse(await readFile(new URL('../data/player-roster.expected.json', import.meta.url), 'utf8'))
const appearance = JSON.parse(await readFile(new URL('../data/player-ipl-appearances.cricsheet.json', import.meta.url), 'utf8'))

test('evidence exactly covers stable roster IDs and preserves Cricsheet appearance counts', () => {
  const counts = validateEvidence(evidence, roster, appearance)
  assert.equal(evidence.records.length, 389)
  assert.deepEqual(counts, {
    nationality: { verified: 389, pending: 0 },
    is_overseas: { verified: 0, pending: 389 },
    is_wicketkeeper: { verified: 389, pending: 0 },
    ipl_appearances: { verified: 389, pending: 0 },
  })
})

test('pending facts remain null and cannot silently become false', () => {
  const copy = structuredClone(evidence)
  const row = copy.records.find((record) => record.fields.is_overseas.status === 'pending')
  row.fields.is_overseas.value = false
  assert.throws(() => validateEvidence(copy, roster, appearance), /pending is_overseas must remain null/)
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

test('role and nationality conflicts are resolved with an explicit convention', () => {
  const conflicts = evidence.conflicts
  assert.equal(conflicts.length, 4)
  assert.equal(conflicts.filter((item) => item.status === 'resolved').length, 4)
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
