import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { buildExistingSelectionPreflightSql } from '../scripts/build-existing-selection-preflight.mjs'

const records = JSON.parse(await readFile(new URL('../data/player-eligibility.import.json', import.meta.url), 'utf8'))
const roster = JSON.parse(await readFile(new URL('../data/player-roster.expected.json', import.meta.url), 'utf8'))

test('pre-migration selection check is roster-bound and covers all existing eligibility rules', () => {
  const sql = buildExistingSelectionPreflightSql(records, roster, new Date('2026-12-29T00:00:00.000Z'))
  assert.match(sql, /Read-only compatibility check/)
  assert.match(sql, /fewer than 15 appearances/)
  assert.match(sql, /HAVING count\(\*\) FILTER \(WHERE p\.is_overseas\) > 4/)
  assert.match(sql, /HAVING count\(\*\) = 11 AND count\(\*\) FILTER \(WHERE p\.is_wicketkeeper\) = 0/)
  assert.match(sql, /b3fb1c3b-09f1-4057-8063-938ebe7cc034/)
  assert.match(sql, /e40f7b2a-949e-4108-b605-11736d270eff/)
})

test('pre-migration selection check refuses incomplete or non-exact local player data', () => {
  assert.throws(() => buildExistingSelectionPreflightSql(records.slice(0, -1), roster), /match the expected roster exactly/)
  const badClassification = structuredClone(records)
  badClassification[0].is_overseas = true
  assert.throws(() => buildExistingSelectionPreflightSql(badClassification, roster), /conflicts with the Arena nationality policy/)
})
