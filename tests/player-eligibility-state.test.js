import test from 'node:test'
import assert from 'node:assert/strict'
import { hasVerifiedPlayerEligibility, isPlayerEligibleForMember, state } from '../src/store/state.js'

const sourcedPlayer = {
  nationality: 'Example nationality',
  ipl_appearances: 15,
  is_overseas: false,
  is_wicketkeeper: true,
  eligibility_verified_at: '2026-12-20T00:00:00.000Z',
  eligibility_metadata_supported: true,
  eligibility_sources: {
    nationality: 'https://example.org/nationality',
    ipl_appearances: 'https://example.org/appearances',
    is_overseas: 'https://example.org/overseas',
    is_wicketkeeper: 'https://example.org/role',
  },
}

test('verified eligibility needs all facts and source records', () => {
  assert.equal(hasVerifiedPlayerEligibility(sourcedPlayer), true)
  assert.equal(hasVerifiedPlayerEligibility({ ...sourcedPlayer, ipl_appearances: 14 }), false)
  assert.equal(hasVerifiedPlayerEligibility({ ...sourcedPlayer, is_overseas: null }), false)
  assert.equal(hasVerifiedPlayerEligibility({ ...sourcedPlayer, eligibility_sources: {} }), false)
  assert.equal(hasVerifiedPlayerEligibility({ ...sourcedPlayer, eligibility_metadata_supported: false }), false)
})

test('role text alone never qualifies a player as a wicketkeeper', () => {
  assert.equal(hasVerifiedPlayerEligibility({ role: 'Wicketkeeper' }), false)
})

test('both modes require verified eligibility and Team vs Team keeps franchise checks', () => {
  const priorRoom = state.room
  try {
    state.room = { mode: 'all_teams' }
    assert.equal(isPlayerEligibleForMember(sourcedPlayer, {}), true)
    assert.equal(isPlayerEligibleForMember({ ...sourcedPlayer, eligibility_verified_at: null }, {}), false)
    state.room = { mode: 'team_vs_team' }
    assert.equal(isPlayerEligibleForMember({ ...sourcedPlayer, franchiseSet: new Set(['CSK']) }, { franchise_id: 'CSK' }), true)
    assert.equal(isPlayerEligibleForMember({ ...sourcedPlayer, franchiseSet: new Set(['CSK']) }, { franchise_id: 'MI' }), false)
  } finally {
    state.room = priorRoom
  }
})
