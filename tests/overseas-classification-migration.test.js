import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const migration = await readFile(new URL('../supabase/migrations/20261228053202_season_aware_overseas_classification.sql', import.meta.url), 'utf8')

test('classification migration stores verified status and provenance while season remains optional', () => {
  assert.match(migration, /ADD COLUMN is_overseas_season smallint/)
  assert.match(migration, /ADD COLUMN overseas_classification_status text NOT NULL DEFAULT 'pending'/)
  assert.match(migration, /ADD COLUMN overseas_classification_source_url text/)
  assert.match(migration, /ADD COLUMN overseas_classification_evidence text/)
  assert.match(migration, /players_nationality_overseas_policy_check/)
  assert.match(migration, /'india'/)
  assert.match(migration, /is_overseas_season IS NULL/)
  assert.doesNotMatch(migration, /UPDATE public\.players\s+SET\s+is_overseas\s*=/i)
})

test('database checks require verified provenance and the draft trigger fails closed', () => {
  assert.match(migration, /overseas_classification_status = 'verified'/)
  assert.match(migration, /is_overseas_season BETWEEN 2008 AND 2100/)
  assert.match(migration, /overseas_classification_source_url IS NOT NULL/)
  assert.match(migration, /overseas_classification_evidence IS NOT NULL/)
  assert.match(migration, /eligibility_sources->>'is_overseas_season'/)
  assert.doesNotMatch(migration, /v_player\.is_overseas_season IS NULL/)
  assert.match(migration, /overseas_classification_status <> 'verified'\s+AND is_overseas IS NULL/)
  assert.match(migration, /v_player\.overseas_classification_status IS DISTINCT FROM 'verified'/)
  assert.match(migration, /SET search_path = ''/)
  assert.match(migration, /Season-aware classification preflight failed; apply 20261228053201 first/)
  assert.match(migration, /classification objects already exist/)
})

test('verified eligibility migration persists evidence confidence levels', async () => {
  const eligibilityMigration = await readFile(new URL('../supabase/migrations/20261228053201_verified_player_eligibility_rules.sql', import.meta.url), 'utf8')
  assert.match(eligibilityMigration, /ADD COLUMN eligibility_confidence jsonb NOT NULL DEFAULT '\{\}'::jsonb/)
  assert.match(eligibilityMigration, /eligibility_confidence->>'nationality'/)
  assert.match(eligibilityMigration, /eligibility_confidence->>'is_wicketkeeper'/)
  assert.match(eligibilityMigration, /Eligibility migration preflight failed; apply the room migration first/)
  assert.match(eligibilityMigration, /eligibility objects already exist/)
})
