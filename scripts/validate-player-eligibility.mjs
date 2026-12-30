import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { classifyNationality, normalizeNationality } from './nationality-policy.mjs'

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const REQUIRED_FACTS = ['nationality', 'ipl_appearances', 'is_overseas', 'is_wicketkeeper']
const CONFIDENCE_VALUES = new Set(['high', 'medium', 'low'])
const FIRST_IPL_SEASON = 2008

function validateSourceUrl(value, field, index) {
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error(`Record ${index + 1}: sources.${field} must be a direct HTTPS URL.`)
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    /(^|\.)(localhost|local|invalid)$/i.test(url.hostname) ||
    /^127\./.test(url.hostname)
  ) {
    throw new Error(`Record ${index + 1}: sources.${field} must be a public HTTPS page without credentials or query parameters.`)
  }
  return url.toString().replace(/\/$/, '')
}

/** Validate reviewed metadata before it is considered for an import. */
export function validatePlayerEligibilityImport(records, expectedRoster, now = new Date()) {
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('The import must be a non-empty JSON array.')
  }
  if (expectedRoster !== undefined && !Array.isArray(expectedRoster)) {
    throw new Error('The expected roster must be a JSON array.')
  }

  const ids = new Set()
  const normalized = records.map((record, index) => {
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      throw new Error(`Record ${index + 1} must be an object.`)
    }
    const id = String(record.id || '').trim()
    const fullName = String(record.full_name || '').trim()
    if (!UUID_PATTERN.test(id)) throw new Error(`Record ${index + 1}: id must be a UUID.`)
    if (!fullName) throw new Error(`Record ${index + 1}: full_name is required.`)
    if (ids.has(id.toLowerCase())) throw new Error(`Duplicate player id: ${id}`)
    ids.add(id.toLowerCase())

    const rawNationality = String(record.nationality || '').trim()
    if (!rawNationality) throw new Error(`Record ${index + 1}: nationality is required.`)
    const nationality = normalizeNationality(rawNationality)
    if (!nationality || classifyNationality(nationality) === null) {
      throw new Error(`Record ${index + 1}: nationality must be recognized by the Arena policy.`)
    }
    if (!Number.isInteger(record.ipl_appearances) || record.ipl_appearances < 0) {
      throw new Error(`Record ${index + 1}: ipl_appearances must be a non-negative integer.`)
    }
    if (typeof record.is_overseas !== 'boolean') {
      throw new Error(`Record ${index + 1}: is_overseas must be true or false.`)
    }
    if (record.is_overseas !== classifyNationality(nationality)) {
      throw new Error(`Record ${index + 1}: is_overseas conflicts with the Arena nationality policy for ${normalizeNationality(nationality)}.`)
    }
    const classification = record.overseas_classification
    if (!classification || typeof classification !== 'object' || Array.isArray(classification)) {
      throw new Error(`Record ${index + 1}: overseas_classification is required.`)
    }
    if (classification.status !== 'verified') {
      throw new Error(`Record ${index + 1}: overseas classification must be verified; pending or conflicting evidence cannot be imported.`)
    }
    const hasSeasonMetadata = classification.latest_ipl_season != null
      || classification.latest_ipl_season_source_url != null
      || classification.latest_ipl_season_evidence != null
    let seasonSourceUrl = null
    if (hasSeasonMetadata) {
      if (!Number.isInteger(classification.latest_ipl_season)
        || classification.latest_ipl_season < FIRST_IPL_SEASON
        || classification.latest_ipl_season > now.getUTCFullYear()) {
        throw new Error(`Record ${index + 1}: optional latest_ipl_season must be a valid IPL season no later than the current year.`)
      }
      seasonSourceUrl = validateSourceUrl(
        classification.latest_ipl_season_source_url,
        'overseas_classification.latest_ipl_season_source_url',
        index
      )
      if (typeof classification.latest_ipl_season_evidence !== 'string' || !classification.latest_ipl_season_evidence.trim()) {
        throw new Error(`Record ${index + 1}: optional latest IPL season needs evidence that its season is the latest season played.`)
      }
    }
    if (typeof classification.is_overseas !== 'boolean') {
      throw new Error(`Record ${index + 1}: overseas_classification.is_overseas must be true or false.`)
    }
    if (classification.is_overseas !== record.is_overseas) {
      throw new Error(`Record ${index + 1}: is_overseas conflicts with overseas_classification.is_overseas.`)
    }
    if (!Array.isArray(classification.evidence) || classification.evidence.length === 0) {
      throw new Error(`Record ${index + 1}: overseas classification requires at least one evidence record.`)
    }
    const overseasEvidence = classification.evidence.map((item, evidenceIndex) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) {
        throw new Error(`Record ${index + 1}: overseas evidence ${evidenceIndex + 1} must be an object.`)
      }
      if (item.is_overseas !== classification.is_overseas) {
        throw new Error(`Record ${index + 1}: nationality classification evidence conflicts on overseas status.`)
      }
      if (typeof item.evidence !== 'string' || !item.evidence.trim()) {
        throw new Error(`Record ${index + 1}: overseas evidence ${evidenceIndex + 1} needs an evidence description.`)
      }
      return {
        is_overseas: item.is_overseas,
        source_url: validateSourceUrl(item.source_url, `overseas_classification.evidence[${evidenceIndex}].source_url`, index),
        evidence: item.evidence.trim(),
      }
    })
    if (typeof record.is_wicketkeeper !== 'boolean') {
      throw new Error(`Record ${index + 1}: is_wicketkeeper must be true or false.`)
    }
    const reviewedAt = new Date(record.reviewed_at)
    if (!record.reviewed_at || Number.isNaN(reviewedAt.getTime()) || reviewedAt > now) {
      throw new Error(`Record ${index + 1}: reviewed_at must be a valid date no later than today.`)
    }
    if (!record.sources || typeof record.sources !== 'object' || Array.isArray(record.sources)) {
      throw new Error(`Record ${index + 1}: sources must identify a source for every fact.`)
    }
    const sources = Object.fromEntries(
      REQUIRED_FACTS.map((field) => [field, validateSourceUrl(record.sources[field], field, index)])
    )
    if (!record.confidence || typeof record.confidence !== 'object' || Array.isArray(record.confidence)) {
      throw new Error(`Record ${index + 1}: confidence must identify each required fact.`)
    }
    const confidence = Object.fromEntries(REQUIRED_FACTS.map((field) => {
      if (!CONFIDENCE_VALUES.has(record.confidence[field])) {
        throw new Error(`Record ${index + 1}: confidence.${field} must be high, medium, or low.`)
      }
      return [field, record.confidence[field]]
    }))
    if (seasonSourceUrl) sources.is_overseas_season = seasonSourceUrl

    return {
      id,
      full_name: fullName,
      nationality,
      ipl_appearances: record.ipl_appearances,
      is_overseas: record.is_overseas,
      is_overseas_season: hasSeasonMetadata ? classification.latest_ipl_season : null,
      overseas_classification_status: classification.status,
      overseas_classification_source_url: overseasEvidence[0].source_url,
      overseas_classification_evidence: overseasEvidence[0].evidence,
      overseas_classification_evidence_records: overseasEvidence,
      is_wicketkeeper: record.is_wicketkeeper,
      eligibility_sources: {
        ...sources,
        is_overseas: overseasEvidence[0].source_url,
      },
      eligibility_confidence: confidence,
      eligibility_verified_at: reviewedAt.toISOString(),
    }
  })

  const normalizedNames = new Set(normalized.map((r) => r.full_name.toLocaleLowerCase()))
  if (normalizedNames.size !== normalized.length) throw new Error('Duplicate player names are not allowed.')

  if (expectedRoster !== undefined) {
    const expected = new Map()
    for (const row of expectedRoster) {
      const id = String(row?.id || '').trim().toLowerCase()
      const name = String(row?.full_name || '').trim()
      if (!UUID_PATTERN.test(id) || !name || expected.has(id)) {
        throw new Error('The expected roster contains a missing or duplicate player id/name.')
      }
      expected.set(id, name)
    }
    if (expected.size !== ids.size || [...expected.keys()].some((id) => !ids.has(id))) {
      throw new Error('Import IDs must match the expected roster exactly; missing and unexpected players are not allowed.')
    }
    for (const row of normalized) {
      if (expected.get(row.id.toLowerCase()) !== row.full_name) {
        throw new Error(`Imported name does not match the expected roster for ${row.id}.`)
      }
    }
  }

  return normalized
}

async function main() {
  const [, , inputPath, expectedPath] = process.argv
  if (!inputPath || inputPath === '--help') {
    console.log('Usage: node scripts/validate-player-eligibility.mjs <reviewed-import.json> [expected-roster.json]')
    console.log('Validates JSON only. It never connects to or writes to Supabase.')
    return
  }
  const records = JSON.parse(await readFile(inputPath, 'utf8'))
  const expectedRoster = expectedPath ? JSON.parse(await readFile(expectedPath, 'utf8')) : undefined
  const result = validatePlayerEligibilityImport(records, expectedRoster)
  console.log(JSON.stringify({ valid: true, records: result.length, players: result }, null, 2))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(`Eligibility import rejected: ${error.message}`)
    process.exitCode = 1
  })
}
