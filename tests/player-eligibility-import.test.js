import test from 'node:test'
import assert from 'node:assert/strict'
import { validatePlayerEligibilityImport } from '../scripts/validate-player-eligibility.mjs'
import { countCricsheetIplAppearances } from '../scripts/count-cricsheet-ipl-appearances.mjs'
import { buildPlayerEligibilityImportSql } from '../scripts/build-player-eligibility-import-sql.mjs'
import { buildEligibilityImportRecords } from '../scripts/export-player-eligibility-import.mjs'

const player = {
  id: '10000000-0000-4000-8000-000000000001',
  full_name: 'Test Player',
  nationality: 'India',
  ipl_appearances: 15,
  is_overseas: false,
  overseas_classification: {
    status: 'verified',
    latest_ipl_season: 2024,
    latest_ipl_season_source_url: 'https://example.org/ipl/stats/test-player',
    latest_ipl_season_evidence: 'Official season statistics show this player appeared in 2024 and no later season.',
    is_overseas: false,
    evidence: [{
      is_overseas: false,
      source_url: 'https://example.org/ipl/2024/player',
      evidence: 'Verified India nationality; Arena policy maps India to Domestic.',
    }],
  },
  is_wicketkeeper: true,
  reviewed_at: '2026-12-20T00:00:00.000Z',
  sources: {
    nationality: 'https://example.org/players/test',
    ipl_appearances: 'https://example.org/ipl/matches',
    is_overseas: 'https://example.org/players/test',
    is_wicketkeeper: 'https://example.org/players/test',
  },
  confidence: {
    nationality: 'medium',
    ipl_appearances: 'high',
    is_overseas: 'medium',
    is_wicketkeeper: 'medium',
  },
}
const now = new Date('2026-12-28T00:00:00.000Z')

test('normalizes required facts while retaining optional season metadata when supplied', () => {
  const [result] = validatePlayerEligibilityImport([player], undefined, now)
  assert.equal(result.ipl_appearances, 15)
  assert.equal(result.is_wicketkeeper, true)
  assert.equal(result.is_overseas_season, 2024)
  assert.equal(result.overseas_classification_status, 'verified')
  assert.equal(result.overseas_classification_source_url, player.overseas_classification.evidence[0].source_url)
  assert.equal(result.eligibility_sources.is_overseas_season, player.overseas_classification.latest_ipl_season_source_url)
  assert.equal(result.eligibility_sources.ipl_appearances, player.sources.ipl_appearances)
  assert.deepEqual(result.eligibility_confidence, player.confidence)
  assert.equal(result.eligibility_verified_at, player.reviewed_at)
})

test('accepts a sourced below-threshold count so the database can reject that player', () => {
  const [result] = validatePlayerEligibilityImport([{ ...player, ipl_appearances: 14 }], undefined, now)
  assert.equal(result.ipl_appearances, 14)
})

test('rejects incomplete facts, provenance, and invalid counts', () => {
  assert.throws(() => validatePlayerEligibilityImport([{ ...player, is_overseas: null }], undefined, now), /is_overseas/)
  assert.throws(() => validatePlayerEligibilityImport([{ ...player, sources: { ...player.sources, nationality: '' } }], undefined, now), /sources.nationality/)
  assert.throws(() => validatePlayerEligibilityImport([{ ...player, confidence: undefined }], undefined, now), /confidence must identify/)
  assert.throws(() => validatePlayerEligibilityImport([{ ...player, confidence: { ...player.confidence, nationality: 'none' } }], undefined, now), /confidence.nationality must be high, medium, or low/)
  assert.throws(() => validatePlayerEligibilityImport([{ ...player, ipl_appearances: 15.5 }], undefined, now), /non-negative integer/)
})

test('import classification must match the normalized nationality policy', () => {
  const overseas = structuredClone(player)
  overseas.nationality = 'South Africa'
  overseas.is_overseas = true
  overseas.overseas_classification.is_overseas = true
  overseas.overseas_classification.evidence[0].is_overseas = true
  const [normalizedOverseas] = validatePlayerEligibilityImport([overseas], undefined, now)
  assert.equal(normalizedOverseas.is_overseas, true)
  assert.equal(normalizedOverseas.nationality, 'South Africa')
  const usaAlias = structuredClone(overseas)
  usaAlias.nationality = 'USA'
  assert.equal(validatePlayerEligibilityImport([usaAlias], undefined, now)[0].nationality, 'United States of America')
  assert.throws(() => validatePlayerEligibilityImport([{ ...player, nationality: 'Overseas' }], undefined, now), /nationality must be recognized/)
  assert.throws(() => validatePlayerEligibilityImport([{ ...player, is_overseas: true }], undefined, now), /conflicts with the Arena nationality policy/)
})

test('latest-season evidence is optional, while malformed optional metadata and invalid classifications fail', () => {
  const missingSeason = structuredClone(player)
  delete missingSeason.overseas_classification.latest_ipl_season
  delete missingSeason.overseas_classification.latest_ipl_season_source_url
  delete missingSeason.overseas_classification.latest_ipl_season_evidence
  const [withoutSeason] = validatePlayerEligibilityImport([missingSeason], undefined, now)
  assert.equal(withoutSeason.is_overseas_season, null)
  assert.equal(withoutSeason.eligibility_sources.is_overseas_season, undefined)
  const invalidSeason = structuredClone(player)
  invalidSeason.overseas_classification.latest_ipl_season = 1900
  assert.throws(() => validatePlayerEligibilityImport([invalidSeason], undefined, now), /optional latest_ipl_season must be a valid IPL season/)
  const invalidClassification = structuredClone(player)
  invalidClassification.overseas_classification.is_overseas = 'domestic'
  assert.throws(() => validatePlayerEligibilityImport([invalidClassification], undefined, now), /is_overseas must be true or false/)
})

test('malformed optional season metadata is rejected without blocking absent season metadata', () => {
  const missingSeasonSource = structuredClone(player)
  missingSeasonSource.overseas_classification.latest_ipl_season_source_url = ''
  assert.throws(() => validatePlayerEligibilityImport([missingSeasonSource], undefined, now), /latest_ipl_season_source_url.*must be a direct HTTPS URL/)
  const missingSeasonEvidence = structuredClone(player)
  missingSeasonEvidence.overseas_classification.latest_ipl_season_evidence = ''
  assert.throws(() => validatePlayerEligibilityImport([missingSeasonEvidence], undefined, now), /optional latest IPL season needs evidence/)
})

test('rejects missing sources, unverified status and conflicting evidence', () => {
  const missingSource = structuredClone(player)
  missingSource.overseas_classification.evidence[0].source_url = ''
  assert.throws(() => validatePlayerEligibilityImport([missingSource], undefined, now), /overseas_classification.*must be a direct HTTPS URL/)
  const pending = structuredClone(player)
  pending.overseas_classification.status = 'pending'
  assert.throws(() => validatePlayerEligibilityImport([pending], undefined, now), /must be verified/)
  const conflictStatus = structuredClone(player)
  conflictStatus.overseas_classification.status = 'conflict'
  assert.throws(() => validatePlayerEligibilityImport([conflictStatus], undefined, now), /must be verified/)
  const conflict = structuredClone(player)
  conflict.overseas_classification.evidence.push({
    is_overseas: true,
    source_url: 'https://example.org/ipl/2024/player-second-source',
    evidence: 'Conflicting source says overseas.',
  })
  assert.throws(() => validatePlayerEligibilityImport([conflict], undefined, now), /classification evidence conflicts on overseas status/)
})

test('rejects duplicate IDs and private or tokenized source URLs', () => {
  assert.throws(() => validatePlayerEligibilityImport([player, player], undefined, now), /Duplicate player id/)
  assert.throws(() => validatePlayerEligibilityImport([
    { ...player, sources: { ...player.sources, nationality: 'https://example.org/players/test?token=secret' } },
  ], undefined, now), /without credentials or query parameters/)
})

test('requires an exact ID and name match when an expected roster is provided', () => {
  assert.throws(() => validatePlayerEligibilityImport([player], [{
    id: player.id,
    full_name: 'Different Player',
  }], now), /does not match the expected roster/)
  assert.throws(() => validatePlayerEligibilityImport([player], [{
    id: '10000000-0000-4000-8000-000000000002',
    full_name: 'Other Player',
  }], now), /match the expected roster exactly/)
})

test('counts Cricsheet IPL match appearances once per player per match by registry ID', () => {
  const roster = [{ id: player.id, full_name: player.full_name, source_player_id: 'a1b2c3d4' }]
  const matches = [
    {
      file: 'match-1.json',
      data: {
        info: {
          event: { name: 'Indian Premier League', match_number: 1 },
          dates: ['2026-04-01'],
          teams: ['Team A', 'Team B'],
          players: { 'Team A': ['Test Player', 'Test Player'], 'Team B': ['Other'] },
          registry: { people: { 'Test Player': 'a1b2c3d4', Other: 'deadbeef' } },
        },
      },
    },
    {
      file: 'match-2.json',
      data: {
        info: {
          event: { name: 'IPL', match_number: 2 },
          dates: ['2026-04-02'],
          teams: ['Team A', 'Team C'],
          players: { 'Team A': ['Test Player'], 'Team C': [] },
          registry: { people: { 'Test Player': 'a1b2c3d4' } },
        },
      },
    },
    {
      file: 'other-league.json',
      data: { info: { event: { name: 'Other League' } } },
    },
  ]
  const result = countCricsheetIplAppearances(matches, roster)
  assert.equal(result.match_count, 2)
  assert.equal(result.players[0].ipl_appearances, 2)
  assert.equal(result.matched_roster_count, 1)
})

test('does not convert missing Cricsheet player IDs into false zero counts', () => {
  const result = countCricsheetIplAppearances([{
    file: 'match-1.json',
    data: {
      info: {
        event: { name: 'Indian Premier League', match_number: 1 },
        dates: ['2026-04-01'],
        teams: ['Team A', 'Team B'],
        players: { 'Team A': ['Other'], 'Team B': [] },
        registry: { people: { Other: 'deadbeef' } },
      },
    },
  }], [{ id: player.id, full_name: player.full_name, source_player_id: 'a1b2c3d4' }])
  assert.equal(result.players[0].ipl_appearances, null)
  assert.equal(result.unmatched_players.length, 1)
})

test('rejects Cricsheet records whose official player list is missing a registry ID', () => {
  assert.throws(() => countCricsheetIplAppearances([{
    file: 'broken.json',
    data: {
      info: {
        event: { name: 'Indian Premier League', match_number: 1 },
        dates: ['2026-04-01'],
        teams: ['Team A', 'Team B'],
        players: { 'Team A': ['Missing'], 'Team B': [] },
        registry: { people: {} },
      },
    },
  }], [{ id: player.id, full_name: player.full_name, source_player_id: 'a1b2c3d4' }]), /registry is missing player/)
})

test('builds roster-bound import SQL without executing it or allowing SQL text injection', () => {
  const input = [{
    ...player,
    full_name: "O'Neil Player",
    sources: { ...player.sources, nationality: 'https://example.org/player' },
  }]
  const roster = [{ ...player, full_name: "O'Neil Player", source_player_id: 'a1b2c3d4' }]
  const sql = buildPlayerEligibilityImportSql(input, roster, now)
  assert.match(sql, /BEGIN;/)
  assert.match(sql, /O''Neil Player/)
  assert.match(sql, /p\.source_player_id = v\.source_player_id/)
  assert.match(sql, /overseas_classification_status = v\.overseas_classification_status/)
  assert.match(sql, /overseas_classification_evidence = v\.overseas_classification_evidence/)
  assert.match(sql, /eligibility_confidence = v\.eligibility_confidence/)
  assert.match(sql, /2024, 'verified'/)
  assert.match(sql, /v_updated <> 1/)
  assert.match(sql, /COMMIT;/)
})

test('generates classification import SQL with NULL optional season metadata', () => {
  const withoutSeason = structuredClone(player)
  delete withoutSeason.overseas_classification.latest_ipl_season
  delete withoutSeason.overseas_classification.latest_ipl_season_source_url
  delete withoutSeason.overseas_classification.latest_ipl_season_evidence
  const roster = [{ ...player, source_player_id: 'a1b2c3d4' }]
  const sql = buildPlayerEligibilityImportSql([withoutSeason], roster, now)
  assert.match(sql, /false, true, null, 'verified'/)
  assert.doesNotMatch(sql, /is_overseas_season', 'https:\/\/example\.org\/ipl\/stats\/test-player/)
})

test('evidence exporter rejects unready manifests and exports optional seasons separately', () => {
  assert.throws(() => buildEligibilityImportRecords({ import_ready: false, records: [] }), /not import-ready/)
  const manifest = {
    generated_at: '2026-12-29',
    import_ready: true,
    conflicts: [],
    records: [{
      id: player.id,
      full_name: player.full_name,
      fields: {
        nationality: { status: 'verified', value: 'India', confidence: 'medium', source_url: player.sources.nationality },
        ipl_appearances: { status: 'verified', value: 15, confidence: 'high', source_url: player.sources.ipl_appearances },
        is_overseas: {
          status: 'verified', value: false, confidence: 'medium', source_url: player.sources.is_overseas,
          evidence: 'India nationality follows the Arena domestic rule.', latest_ipl_season_status: 'pending',
        },
        is_wicketkeeper: { status: 'verified', value: true, confidence: 'medium', source_url: player.sources.is_wicketkeeper },
      },
    }],
  }
  const [record] = buildEligibilityImportRecords(manifest)
  assert.equal(record.overseas_classification.is_overseas, false)
  assert.equal(record.overseas_classification.latest_ipl_season, undefined)
  assert.equal(record.reviewed_at, '2026-12-29T00:00:00.000Z')
})
