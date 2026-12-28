import test from 'node:test'
import assert from 'node:assert/strict'
import { validatePlayerEligibilityImport } from '../scripts/validate-player-eligibility.mjs'
import { countCricsheetIplAppearances } from '../scripts/count-cricsheet-ipl-appearances.mjs'
import { buildPlayerEligibilityImportSql } from '../scripts/build-player-eligibility-import-sql.mjs'

const player = {
  id: '10000000-0000-4000-8000-000000000001',
  full_name: 'Test Player',
  nationality: 'Test nationality',
  ipl_appearances: 15,
  is_overseas: false,
  is_wicketkeeper: true,
  reviewed_at: '2026-12-20T00:00:00.000Z',
  sources: {
    nationality: 'https://example.org/players/test',
    ipl_appearances: 'https://example.org/ipl/matches',
    is_overseas: 'https://example.org/players/test',
    is_wicketkeeper: 'https://example.org/players/test',
  },
}
const now = new Date('2026-12-28T00:00:00.000Z')

test('normalizes a complete, sourced player record without changing facts', () => {
  const [result] = validatePlayerEligibilityImport([player], undefined, now)
  assert.equal(result.ipl_appearances, 15)
  assert.equal(result.is_wicketkeeper, true)
  assert.equal(result.eligibility_sources.ipl_appearances, player.sources.ipl_appearances)
  assert.equal(result.eligibility_verified_at, player.reviewed_at)
})

test('accepts a sourced below-threshold count so the database can reject that player', () => {
  const [result] = validatePlayerEligibilityImport([{ ...player, ipl_appearances: 14 }], undefined, now)
  assert.equal(result.ipl_appearances, 14)
})

test('rejects incomplete facts, provenance, and invalid counts', () => {
  assert.throws(() => validatePlayerEligibilityImport([{ ...player, is_overseas: null }], undefined, now), /is_overseas/)
  assert.throws(() => validatePlayerEligibilityImport([{ ...player, sources: { ...player.sources, nationality: '' } }], undefined, now), /sources.nationality/)
  assert.throws(() => validatePlayerEligibilityImport([{ ...player, ipl_appearances: 15.5 }], undefined, now), /non-negative integer/)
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
  assert.match(sql, /v_updated <> 1/)
  assert.match(sql, /COMMIT;/)
})
