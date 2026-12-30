import test from 'node:test'
import assert from 'node:assert/strict'
import { hasVerifiedPlayerEligibility, isPlayerEligibleForMember, state } from '../src/store/state.js'

const sourcedPlayer = {
  nationality: 'Example nationality',
  ipl_appearances: 15,
  is_overseas: false,
  overseas_classification_status: 'verified',
  overseas_classification_source_url: 'https://example.org/overseas',
  overseas_classification_evidence: 'Official IPL record confirms domestic registration.',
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

test('verified eligibility needs required facts and sources but not optional latest-season metadata', () => {
  assert.equal(hasVerifiedPlayerEligibility(sourcedPlayer), true)
  assert.equal(hasVerifiedPlayerEligibility({ ...sourcedPlayer, ipl_appearances: 14 }), false)
  assert.equal(hasVerifiedPlayerEligibility({ ...sourcedPlayer, is_overseas: null }), false)
  assert.equal(hasVerifiedPlayerEligibility({ ...sourcedPlayer, is_overseas_season: null }), true)
  assert.equal(hasVerifiedPlayerEligibility({ ...sourcedPlayer, overseas_classification_status: 'conflict' }), false)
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
