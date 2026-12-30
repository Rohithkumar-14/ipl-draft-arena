import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const migrationPath = new URL('../supabase/migrations/20261228053200_room_scoped_draft_and_batting_order.sql', import.meta.url)
const migration = await readFile(migrationPath, 'utf8')

function canUndo({ status = 'drafting', phase, latestType, latestOwner, caller, currentTurn, seat1, regularCount, impactCount }) {
  if (status !== 'drafting' || latestOwner !== caller) return false
  if (phase === 'regular') {
    return latestType === 'regular' && regularCount >= 1 && regularCount <= 21 && impactCount === 0 && currentTurn !== caller
  }
  if (phase === 'impact' && latestType === 'regular') {
    return regularCount === 22 && impactCount === 0 && currentTurn === seat1
  }
  if (phase === 'impact' && latestType === 'impact') {
    return regularCount === 22 && impactCount === 1 && currentTurn !== caller
  }
  return false
}

function canRestoreSnapshot({ snapshot, current }) {
  return JSON.stringify(snapshot) === JSON.stringify(current)
}

function restoreBeforePick({ before, afterPick, current }) {
  if (!canRestoreSnapshot({ snapshot: afterPick, current })) return null
  return before
}

test('22nd regular pick can be undone when seat 2 made it and seat 1 is current', () => {
  assert.equal(canUndo({ phase: 'impact', latestType: 'regular', latestOwner: 'seat2', caller: 'seat2', currentTurn: 'seat1', seat1: 'seat1', regularCount: 22, impactCount: 0 }), true)
})

test('22nd regular pick can be undone when seat 1 made it and remains current', () => {
  assert.equal(canUndo({ phase: 'impact', latestType: 'regular', latestOwner: 'seat1', caller: 'seat1', currentTurn: 'seat1', seat1: 'seat1', regularCount: 22, impactCount: 0 }), true)
})

test('regular picks 1 through 21 remain undoable only on the opponent turn', () => {
  for (let count = 1; count <= 21; count++) {
    assert.equal(canUndo({ phase: 'regular', latestType: 'regular', latestOwner: 'seat1', caller: 'seat1', currentTurn: 'seat2', seat1: 'seat1', regularCount: count, impactCount: 0 }), true, `regular count ${count}`)
  }
})

test('the first Impact Player selection is undoable before the opponent selects', () => {
  assert.equal(canUndo({ phase: 'impact', latestType: 'impact', latestOwner: 'seat1', caller: 'seat1', currentTurn: 'seat2', seat1: 'seat1', regularCount: 22, impactCount: 1 }), true)
})

test('undo rejects a pick after the opponent has selected and rejects completed rooms', () => {
  assert.equal(canUndo({ phase: 'regular', latestType: 'regular', latestOwner: 'seat2', caller: 'seat1', currentTurn: 'seat1', seat1: 'seat1', regularCount: 2, impactCount: 0 }), false)
  assert.equal(canUndo({ status: 'completed', phase: 'impact', latestType: 'impact', latestOwner: 'seat1', caller: 'seat1', currentTurn: 'seat2', seat1: 'seat1', regularCount: 22, impactCount: 1 }), false)
})

test('snapshots restore shift, swap, unassigned positions, and the empty first-pick lineup', () => {
  const before = [
    { player_id: 'a', batting_position: 2 },
    { player_id: 'b', batting_position: 3 },
    { player_id: 'c', batting_position: null },
  ]
  const afterShift = [
    { player_id: 'new', batting_position: 2 },
    { player_id: 'a', batting_position: 3 },
    { player_id: 'b', batting_position: 4 },
    { player_id: 'c', batting_position: null },
  ]
  const afterSwap = [
    { player_id: 'a', batting_position: 1 },
    { player_id: 'new', batting_position: 2 },
    { player_id: 'b', batting_position: 3 },
    { player_id: 'c', batting_position: null },
  ]
  assert.deepEqual(restoreBeforePick({ before, afterPick: afterShift, current: afterShift }), before)
  assert.deepEqual(restoreBeforePick({ before, afterPick: afterSwap, current: afterSwap }), before)
  assert.deepEqual(restoreBeforePick({ before: [], afterPick: [{ player_id: 'first', batting_position: 1 }], current: [{ player_id: 'first', batting_position: 1 }] }), [])
})

test('a post-pick manual batting-order edit blocks undo instead of being overwritten', () => {
  const postPick = [
    { player_id: 'a', batting_position: 3 },
    { player_id: 'new', batting_position: 2 },
  ]
  const manuallyEdited = [
    { player_id: 'new', batting_position: 1 },
    { player_id: 'a', batting_position: 2 },
  ]
  assert.equal(restoreBeforePick({ before: [{ player_id: 'a', batting_position: 1 }], afterPick: postPick, current: manuallyEdited }), null)
})

test('SQL stores before/after snapshots and checks the phase-specific 22nd-pick turn', () => {
  assert.match(migration, /Room migration preflight failed; batting-order objects already exist/)
  assert.match(migration, /ADD COLUMN batting_order_before jsonb/)
  assert.match(migration, /ADD COLUMN batting_order_after jsonb/)
  assert.match(migration, /SET batting_order_after = v_batting_order_after/)
  assert.match(migration, /v_room\.phase = 'impact' AND v_last\.selection_type = 'regular'/)
  assert.match(migration, /v_room\.phase = 'impact' AND v_last\.selection_type = 'impact'/)
  assert.match(migration, /Your batting order changed after this pick; undo was stopped to preserve your manual edits/)
})

test('migration validates expected schema, deterministically backfills existing orders, and reconciles full rooms', () => {
  assert.match(migration, /Room migration preflight failed; required live columns are missing/)
  assert.match(migration, /ORDER BY s\.pick_number, s\.pick_order, s\.id/)
  assert.match(migration, /SET batting_position = ranked\.batting_position/)
  assert.match(migration, /SET status = 'completed', phase = 'completed', current_turn_user_id = NULL/)
  assert.match(migration, /AND \(SELECT count\(\*\) FROM public\.team_selections AS s WHERE s\.room_id = r\.id AND s\.selection_type = 'impact'\) = 2/)
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.join_draft_room\(text, text, text\) TO authenticated/)
  assert.match(migration, /FROM PUBLIC, anon, authenticated, service_role/)
})

test('toss RPC rejects a NULL choice before locking or updating the room', () => {
  const toss = migration.slice(
    migration.indexOf('CREATE OR REPLACE FUNCTION public.resolve_draft_toss_in_room'),
    migration.indexOf('-- Explicit-room picker')
  )
  const nullGuard = toss.indexOf('IF p_choice IS NULL THEN')
  const choiceValidation = toss.indexOf("IF p_choice NOT IN ('heads', 'tails')")
  const roomLock = toss.indexOf('FOR UPDATE')
  const roomUpdate = toss.indexOf('UPDATE public.rooms')
  assert.ok(nullGuard >= 0 && nullGuard < choiceValidation)
  assert.ok(choiceValidation < roomLock && roomLock < roomUpdate)
})

test('reorder validates payload and roster before its first batting-position update', () => {
  const reorder = migration.slice(migration.indexOf('CREATE OR REPLACE FUNCTION public.reorder_batting_order'), migration.indexOf('-- Undo is room-explicit'))
  const firstMutation = reorder.indexOf('UPDATE public.team_selections AS s SET batting_position = NULL')
  assert.ok(firstMutation > 0)
  for (const message of [
    'must include player_id',
    'valid UUID',
    'must include batting_position',
    'must be an integer',
    'must be between 1 and 11',
    'Duplicate player_id values',
    'Duplicate batting_position values',
    'must belong to your regular XI',
  ]) {
    assert.ok(reorder.indexOf(message) >= 0, `missing validation: ${message}`)
    assert.ok(reorder.indexOf(message) < firstMutation, `validation occurs after update: ${message}`)
  }
})
