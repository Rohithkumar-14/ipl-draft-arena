import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  buildOverseasResearchIndex,
  evaluateOverseasEvidence,
  parsePlayerSummaryTsv,
} from '../scripts/build-overseas-research-index.mjs'

const tsvRow = (name, seasons = '2024 to 2026', nationality = 'India') => `${name} ${nationality}\tLucknow Super Giants\t${seasons}\t12\t1,234\t5`
const verifiedPair = {
  source_player_id: 'aaaaaaaa',
  latest_season: 2026,
  participation_evidence: {
    status: 'verified', season: 2026, source_player_id: 'aaaaaaaa',
    source_url: 'https://www.iplt20.com/players/example/stats', evidence: 'Official season table records 12 appearances.',
  },
  classification_evidence: [{
    status: 'verified', season: 2026, source_player_id: 'aaaaaaaa', value: true,
    source_url: 'https://www.iplt20.com/example-squad.pdf', evidence: 'The list marks this player with the overseas symbol.',
  }],
}

test('parses supplied season summaries as candidate leads, never as evidence', () => {
  const [row] = parsePlayerSummaryTsv(tsvRow('Player Example'))
  assert.equal(row.player_name, 'Player Example')
  assert.equal(row.candidate_latest_season, 2026)
  assert.equal(row.matches, 12)
  assert.equal(row.runs, 1234)
  assert.equal(row.wickets, 5)
})

test('ambiguous names and duplicate source rows do not assign a candidate season', () => {
  const roster = [
    { id: 'id-1', full_name: 'Sam Example', source_player_id: 'aaaaaaaa' },
    { id: 'id-2', full_name: 'Sam Example', source_player_id: 'bbbbbbbb' },
  ]
  const sourceRows = parsePlayerSummaryTsv(tsvRow('Sam Example').replace('2024 to 2026', '2026'))
  const index = buildOverseasResearchIndex({ roster, sourceRows, crosswalk: [], evidenceManifest: { records: [] }, seasonSources: [] })
  assert.ok(index.records.every((record) => record.source_match_status === 'ambiguous_identity'))
  assert.ok(index.records.every((record) => record.candidate_latest_season === null))

  const onePlayer = [roster[0]]
  const duplicateRows = parsePlayerSummaryTsv(`${tsvRow('Sam Example')}\n${tsvRow('Sam Example', '2025')}`)
  const duplicateIndex = buildOverseasResearchIndex({ roster: onePlayer, sourceRows: duplicateRows, crosswalk: [], evidenceManifest: { records: [] }, seasonSources: [] })
  assert.equal(duplicateIndex.records[0].source_match_status, 'ambiguous_source_rows')
  assert.equal(duplicateIndex.records[0].candidate_latest_season, null)
})

test('verified Cricsheet crosswalk aliases match a source name without changing roster identity', () => {
  const player = { id: 'stable-player-id', full_name: 'A Example', source_player_id: 'aaaaaaaa' }
  const index = buildOverseasResearchIndex({
    roster: [player],
    sourceRows: parsePlayerSummaryTsv(tsvRow('Official Example')),
    crosswalk: [{ cricsheet_id: 'aaaaaaaa', name: 'Official Example', full_name: 'Official Example Longname' }],
    evidenceManifest: { records: [] },
    seasonSources: [],
  })
  assert.equal(index.records[0].player_id, 'stable-player-id')
  assert.equal(index.records[0].cricsheet_id, 'aaaaaaaa')
  assert.equal(index.records[0].source_match_status, 'matched')
  assert.equal(index.records[0].candidate_latest_season, 2026)
  assert.equal(index.records[0].classification_status, 'pending')
})

test('a season mismatch prevents evidence from being attached to the latest season', () => {
  const result = evaluateOverseasEvidence({
    ...verifiedPair,
    participation_evidence: { ...verifiedPair.participation_evidence, season: 2025 },
  })
  assert.equal(result.status, 'pending')
  assert.match(result.reason, /does not match latest season/)
})

test('missing source URLs or descriptions keep a record pending', () => {
  const result = evaluateOverseasEvidence({
    ...verifiedPair,
    classification_evidence: [{ ...verifiedPair.classification_evidence[0], source_url: null, evidence: '' }],
  })
  assert.equal(result.status, 'pending')
  assert.equal(result.value, null)
})

test('conflicting verified classification evidence is reported as conflict', () => {
  const result = evaluateOverseasEvidence({
    ...verifiedPair,
    classification_evidence: [
      ...verifiedPair.classification_evidence,
      { ...verifiedPair.classification_evidence[0], value: false, evidence: 'A second official same-season list has no overseas marker.' },
    ],
  })
  assert.equal(result.status, 'conflict')
  assert.equal(result.value, null)
})

test('an unknown Overseas label without accepted nationality evidence stays pending', () => {
  const sourceRows = parsePlayerSummaryTsv(tsvRow('Player Example', '2026', 'Overseas'))
  const index = buildOverseasResearchIndex({
    roster: [{ id: 'id-1', full_name: 'Player Example', source_player_id: 'aaaaaaaa' }],
    sourceRows,
    crosswalk: [],
    evidenceManifest: { records: [] },
    seasonSources: [],
  })
  assert.equal(index.records[0].candidate_nationality_or_source_label, 'Overseas')
  assert.equal(index.records[0].classification_status, 'pending')
  assert.equal(index.records[0].is_overseas, null)
})

test('checked-in bulk index covers the unchanged 389-player roster and keeps candidates separate', async () => {
  const [index, roster, appearances] = await Promise.all([
    readFile(new URL('../data/overseas-classification-research-index.json', import.meta.url), 'utf8').then(JSON.parse),
    readFile(new URL('../data/player-roster.expected.json', import.meta.url), 'utf8').then(JSON.parse),
    readFile(new URL('../data/player-ipl-appearances.cricsheet.json', import.meta.url), 'utf8').then((text) => JSON.parse(text).records),
  ])
  assert.equal(index.records.length, 389)
  assert.deepEqual(index.records.map(({ player_id, player_name, cricsheet_id }) => [player_id, player_name, cricsheet_id]),
    roster.map(({ id, full_name, source_player_id }) => [id, full_name, source_player_id]))
  assert.equal(index.counts.matched, 287)
  assert.equal(index.counts.ambiguous_source_rows, 1)
  assert.equal(index.counts.unmatched, 101)
  assert.equal(index.counts.classification.verified, 389)
  assert.equal(index.counts.classification.pending, 0)
  assert.equal(index.counts.classification.conflict, 0)
  assert.deepEqual(index.candidate_latest_season_counts,
    { 2010: 2, 2011: 6, 2012: 6, 2013: 8, 2014: 1, 2015: 1, 2016: 1, 2017: 4, 2018: 10, 2019: 13, 2020: 6, 2021: 16, 2022: 15, 2023: 15, 2024: 22, 2025: 31, 2026: 130 })
  assert.ok(index.records.every((record, i) => record.player_id === appearances[i].id && record.player_name === appearances[i].full_name && record.cricsheet_id === appearances[i].source_player_id))
  assert.ok(index.records.every((record) => record.is_overseas === (record.normalized_nationality !== 'India')))
  assert.equal(index.supplied_dataset.license, 'Not stated in the supplied text.')
})
