import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { classifyNationality, normalizeNationality } from './nationality-policy.mjs'

const FIELD_NAMES = ['nationality', 'is_overseas', 'is_wicketkeeper', 'ipl_appearances']
const CONFIDENCE = new Set(['high', 'medium', 'low', 'none'])

function fail(message) {
  throw new Error(message)
}

function validateEvidence(evidence, roster, appearance) {
  if (!evidence || !Array.isArray(evidence.records)) fail('Evidence records must be an array.')
  if (!Array.isArray(roster) || !Array.isArray(appearance?.records)) fail('Roster and appearance snapshot are required.')
  if (evidence.records.length !== roster.length) fail('Evidence record count must equal the roster count.')

  const rosterById = new Map(roster.map((row) => [row.id.toLowerCase(), row]))
  const rosterBySourceId = new Map(roster.map((row) => [String(row.source_player_id).toLowerCase(), row]))
  const appearanceById = new Map(appearance.records.map((row) => [row.id.toLowerCase(), row]))
  const seen = new Set()
  const counts = Object.fromEntries(FIELD_NAMES.map((field) => [field, { verified: 0, pending: 0 }]))
  const seasonCounts = { verified: 0, pending: 0 }

  for (const [index, record] of evidence.records.entries()) {
    const id = String(record?.id ?? '').toLowerCase()
    const expected = rosterById.get(id)
    if (!expected) fail(`Evidence record ${index + 1}: player ID is not in the roster.`)
    if (seen.has(id)) fail(`Evidence record ${index + 1}: duplicate player ID ${id}.`)
    seen.add(id)
    if (record.full_name !== expected.full_name) fail(`Evidence record ${index + 1}: player name differs from the roster.`)
    if (String(record.source_player_id).toLowerCase() !== String(expected.source_player_id).toLowerCase()) {
      fail(`Evidence record ${index + 1}: stable source player ID differs from the roster.`)
    }
    if (!/^[0-9a-f]{8}$/i.test(String(record.source_player_id))) {
      fail(`Evidence record ${index + 1}: source player ID must be a Cricsheet registry ID.`)
    }

    const appearanceRow = appearanceById.get(id)
    if (!appearanceRow
      || record.ipl_appearances !== appearanceRow.ipl_appearances
      || record.fields?.ipl_appearances?.value !== appearanceRow.ipl_appearances) {
      fail(`Evidence record ${index + 1}: appearance count differs from the Cricsheet snapshot.`)
    }

    if (!record.fields || FIELD_NAMES.some((field) => !record.fields[field])) {
      fail(`Evidence record ${index + 1}: all four field evidence objects are required.`)
    }
    for (const field of FIELD_NAMES) {
      const item = record.fields[field]
      if (!['verified', 'pending'].includes(item.status)) fail(`Evidence record ${index + 1}: invalid ${field} status.`)
      if (!CONFIDENCE.has(item.confidence)) fail(`Evidence record ${index + 1}: invalid ${field} confidence.`)
      if (!String(item.source_type ?? '').trim() || !String(item.evidence ?? '').trim()) {
        fail(`Evidence record ${index + 1}: ${field} needs source type and evidence text, including when pending.`)
      }
      if (!item.identity_match || !String(item.identity_match.method ?? '').trim()) {
        fail(`Evidence record ${index + 1}: ${field} needs an identity-match explanation.`)
      }

      if (field === 'is_overseas') {
        if (!['verified', 'pending'].includes(item.latest_ipl_season_status)) {
          fail(`Evidence record ${index + 1}: invalid latest IPL season evidence status.`)
        }
        if (item.latest_ipl_season_status === 'verified') {
          if (!Number.isInteger(item.latest_ipl_season) || item.latest_ipl_season < 2008 || item.latest_ipl_season > 2100) {
            fail(`Evidence record ${index + 1}: verified latest IPL season must be a valid season.`)
          }
          if (typeof item.latest_ipl_season_evidence !== 'string' || !item.latest_ipl_season_evidence.trim()) {
            fail(`Evidence record ${index + 1}: verified latest IPL season needs an evidence description.`)
          }
          let seasonSource
          try {
            seasonSource = new URL(item.latest_ipl_season_source_url)
          } catch {
            fail(`Evidence record ${index + 1}: verified latest IPL season needs a valid source URL.`)
          }
          if (seasonSource.protocol !== 'https:' || seasonSource.username || seasonSource.password
            || seasonSource.search || seasonSource.hash || /(^|\.)(localhost|local|invalid)$/i.test(seasonSource.hostname)
            || /^127\./.test(seasonSource.hostname)) {
            fail(`Evidence record ${index + 1}: latest IPL season source must be a public HTTPS page without credentials or tokens.`)
          }
          seasonCounts.verified++
        } else {
          if (item.latest_ipl_season !== null || item.latest_ipl_season_source_url !== null || item.latest_ipl_season_evidence !== null) {
            fail(`Evidence record ${index + 1}: pending latest IPL season evidence must remain null.`)
          }
          seasonCounts.pending++
        }
      }
      if (item.identity_match.cricsheet_id
        && item.identity_match.cricsheet_id.toLowerCase() !== String(record.source_player_id).toLowerCase()) {
        fail(`Evidence record ${index + 1}: ${field} identity crosswalk points to another Cricsheet ID.`)
      }
      if (item.identity_match.roster_source_player_id
        && item.identity_match.roster_source_player_id.toLowerCase() !== String(record.source_player_id).toLowerCase()) {
        fail(`Evidence record ${index + 1}: ${field} identity crosswalk points to another roster ID.`)
      }

      if (item.status === 'pending') {
        if (item.value !== null) fail(`Evidence record ${index + 1}: pending ${field} must remain null.`)
        if (item.confidence !== 'none') fail(`Evidence record ${index + 1}: pending ${field} must have none confidence.`)
        if (item.source_url !== null) {
          let pendingSource
          try {
            pendingSource = new URL(item.source_url)
          } catch {
            fail(`Evidence record ${index + 1}: pending ${field} source URL must be valid HTTPS or null.`)
          }
          if (pendingSource.protocol !== 'https:' || pendingSource.username || pendingSource.password) {
            fail(`Evidence record ${index + 1}: pending ${field} source URL must be public HTTPS or null.`)
          }
        }
        counts[field].pending++
        continue
      }

      if (item.confidence === 'none') fail(`Evidence record ${index + 1}: verified ${field} cannot have none confidence.`)
      let source
      try {
        source = new URL(item.source_url)
      } catch {
        fail(`Evidence record ${index + 1}: verified ${field} needs a valid source URL.`)
      }
      if (source.protocol !== 'https:' || source.username || source.password) {
        fail(`Evidence record ${index + 1}: verified ${field} source must be public HTTPS.`)
      }
      if (field === 'nationality' && (typeof item.value !== 'string' || !item.value.trim())) {
        fail(`Evidence record ${index + 1}: verified nationality must be a non-empty string.`)
      }
      if (['is_overseas', 'is_wicketkeeper'].includes(field) && typeof item.value !== 'boolean') {
        fail(`Evidence record ${index + 1}: verified ${field} must be boolean.`)
      }
      if (field === 'ipl_appearances' && (!Number.isInteger(item.value) || item.value < 15)) {
        fail(`Evidence record ${index + 1}: verified appearances must be an integer of at least 15.`)
      }
      counts[field].verified++
    }
    const nationality = record.fields.nationality
    const overseas = record.fields.is_overseas
    if (nationality.status === 'verified' && overseas.status === 'verified') {
      const normalized = normalizeNationality(nationality.value)
      if (!normalized) fail(`Evidence record ${index + 1}: verified nationality is not recognized by the Arena policy.`)
      if (nationality.normalized_value !== normalized) fail(`Evidence record ${index + 1}: normalized nationality does not match its raw value.`)
      if (overseas.value !== classifyNationality(normalized)) {
        fail(`Evidence record ${index + 1}: overseas classification conflicts with the Arena nationality policy.`)
      }
      if (!String(overseas.source_type).includes('Nationality-based Arena policy')) {
        fail(`Evidence record ${index + 1}: overseas classification must identify the nationality policy.`)
      }
    }
  }
  if (seen.size !== roster.length) fail('Evidence does not cover every roster ID.')
  for (const field of FIELD_NAMES) {
    if (evidence.summary?.field_counts?.[field]?.verified !== counts[field].verified
      || evidence.summary?.field_counts?.[field]?.pending !== counts[field].pending) {
      fail(`Summary counts do not match evidence records for ${field}.`)
    }
  }
  if (evidence.summary?.latest_ipl_season_counts?.verified !== seasonCounts.verified
    || evidence.summary?.latest_ipl_season_counts?.pending !== seasonCounts.pending) {
    fail('Summary counts do not match latest IPL season evidence.')
  }
  if (!Array.isArray(evidence.conflicts)) fail('Cross-source conflicts must be listed.')
  for (const conflict of evidence.conflicts) {
    if (!rosterBySourceId.has(String(conflict.source_player_id).toLowerCase())) {
      fail(`Conflict record has an unknown roster ID: ${conflict.source_player_id}`)
    }
    if (!['resolved', 'pending'].includes(conflict.status) || !Array.isArray(conflict.source_urls)
      || conflict.source_urls.length === 0) {
      fail(`Conflict record for ${conflict.player} is missing status or source URLs.`)
    }
    if (conflict.source_urls.some((value) => {
      try {
        const source = new URL(value)
        return source.protocol !== 'https:' || source.username || source.password
      } catch {
        return true
      }
    })) fail(`Conflict record for ${conflict.player} has an invalid source URL.`)
    if (conflict.status === 'resolved' && !String(conflict.resolution ?? '').trim()) {
      fail(`Resolved conflict for ${conflict.player} needs a documented resolution.`)
    }
  }
  const requiredFactsComplete = FIELD_NAMES.every((field) => counts[field].pending === 0)
  const unresolvedRequiredConflict = evidence.conflicts.some((conflict) =>
    conflict.status === 'pending' && FIELD_NAMES.includes(conflict.field)
  )
  const importReady = requiredFactsComplete && !unresolvedRequiredConflict
  if (evidence.import_ready !== importReady || evidence.summary?.import_ready !== importReady) {
    fail(`Evidence import_ready must be ${importReady} based on required facts and unresolved required conflicts.`)
  }
  return { ...counts, latest_ipl_season: seasonCounts }
}

async function main() {
  const base = process.cwd()
  const [evidence, roster, appearance] = await Promise.all([
    readFile(resolve(base, 'data/player-eligibility-evidence.json'), 'utf8').then(JSON.parse),
    readFile(resolve(base, 'data/player-roster.expected.json'), 'utf8').then(JSON.parse),
    readFile(resolve(base, 'data/player-ipl-appearances.cricsheet.json'), 'utf8').then(JSON.parse),
  ])
  const counts = validateEvidence(evidence, roster, appearance)
  console.log(JSON.stringify({ records: evidence.records.length, counts, import_ready: evidence.import_ready }, null, 2))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}

export { validateEvidence }
