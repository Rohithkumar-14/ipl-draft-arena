import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { classifyNationality, normalizeNationality } from './nationality-policy.mjs'

const countries = [
  'United Arab Emirates', 'West Indies', 'South Africa', 'New Zealand', 'Sri Lanka',
  'Bangladesh', 'Afghanistan', 'Netherlands', 'Zimbabwe', 'Australia', 'England',
  'Pakistan', 'India', 'Ireland', 'Scotland', 'Canada', 'Namibia', 'Nepal', 'USA', 'Overseas',
]

export const OVERSEAS_RESEARCH_SOURCE_INDEX = [
  {
    season: 2023,
    classification_source_url: 'https://www.iplt20.com/cms/files/jot2qw8s50z1/3qiOMHGiwvZafPGzG2Fi8F/5b4eaa6122db6e61423653a2bf97a4db/TATA_IPL_2023-Playing_Retention_List-15.11.pdf',
    classification_source_type: 'Official IPL 2023 playing retention list; its legend marks overseas players with a bullet',
    scope: 'Partial retained-player list. A listed marker is usable; absence from this list proves nothing.',
    participation_source_url: 'https://www.iplt20.com/stats',
    participation_source_type: 'Official IPL stats index; a player-specific season row is required.',
  },
  {
    season: 2025,
    classification_source_url: 'https://documents.iplt20.com/smart-images/1730381551643_IPL-2025-Retained-Players.pdf',
    classification_source_type: 'Official IPL 2025 retained-player list; its legend defines * as an overseas player',
    scope: 'Partial retained-player list. A listed marker is usable; absence from this list proves nothing.',
    participation_source_url: 'https://www.iplt20.com/stats',
    participation_source_type: 'Official IPL stats index; a player-specific season row is required.',
  },
  {
    season: 2026,
    classification_source_url: 'https://www.iplt20.com/cms/files/jot2qw8s50z1/1LXGg547XOLG4WJIDs5zXj/522255a812aba04723a2557714749115/TATA_IPL_2026_-_Playing_Squad_-_15.11.2025.pdf',
    classification_source_type: 'Official IPL 2026 playing-squad list; its legend defines * as an overseas player',
    scope: 'Use explicit player markers only. Squad membership does not establish that a player appeared.',
    participation_source_url: 'https://www.iplt20.com/stats',
    participation_source_type: 'Official IPL stats index; a player-specific season row is required.',
  },
]

export function normalizePlayerName(value) {
  return String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function splitNameAndNationality(value) {
  const text = String(value || '').trim()
  const country = [...countries].sort((a, b) => b.length - a.length).find((item) => text.endsWith(` ${item}`))
  if (!country) throw new Error(`Could not parse nationality suffix in source row: ${text}`)
  return { player_name: text.slice(0, -(country.length + 1)).trim(), nationality: country }
}

function parseInteger(value, label, rowNumber) {
  const normalized = String(value || '').replaceAll(',', '').trim()
  if (!/^\d+$/.test(normalized)) throw new Error(`Source row ${rowNumber} has invalid ${label}.`)
  return Number(normalized)
}

export function parsePlayerSummaryTsv(text) {
  const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).filter((line) => line.trim())
  return lines.map((line, index) => {
    const rowNumber = index + 1
    const columns = line.split('\t')
    if (columns.length !== 6) throw new Error(`Source row ${rowNumber} must have six tab-separated columns.`)
    const { player_name, nationality } = splitNameAndNationality(columns[0])
    const seasons = columns[2].match(/\b(?:19|20)\d{2}\b/g)?.map(Number) || []
    if (!player_name || seasons.length < 1) throw new Error(`Source row ${rowNumber} has no player name or season.`)
    const first = seasons[0]
    const latest = seasons.at(-1)
    if (latest < first || seasons.some((year) => year < 2008 || year > 2100)) throw new Error(`Source row ${rowNumber} has an invalid season range.`)
    return {
      source_row: rowNumber,
      player_name,
      nationality,
      franchises: columns[1].split(',').map((team) => team.trim()).filter(Boolean),
      season_range: columns[2].trim(),
      candidate_latest_season: latest,
      matches: parseInteger(columns[3], 'matches', rowNumber),
      runs: parseInteger(columns[4], 'runs', rowNumber),
      wickets: parseInteger(columns[5], 'wickets', rowNumber),
    }
  })
}

function validEvidence(evidence, playerId, season) {
  if (!evidence || evidence.status !== 'verified' || evidence.season !== season) return false
  if (evidence.source_player_id !== playerId || typeof evidence.evidence !== 'string' || !evidence.evidence.trim()) return false
  try {
    const url = new URL(evidence.source_url)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

export function evaluateOverseasEvidence({ source_player_id, latest_season, participation_evidence, classification_evidence = [] }) {
  const pending = (reason) => ({ status: 'pending', value: null, reason })
  if (!Number.isInteger(latest_season)) return pending('latest season is not established')
  if (!validEvidence(participation_evidence, source_player_id, latest_season)) {
    return pending(participation_evidence?.season && participation_evidence.season !== latest_season
      ? 'participation evidence season does not match latest season'
      : 'verified participation evidence with URL and description is missing')
  }
  if (!Array.isArray(classification_evidence) || classification_evidence.length === 0) {
    return pending('verified season-specific classification evidence is missing')
  }
  if (classification_evidence.some((item) => !validEvidence(item, source_player_id, latest_season))) {
    return pending(classification_evidence.some((item) => item?.season && item.season !== latest_season)
      ? 'classification evidence season does not match latest season'
      : 'classification evidence is incomplete or unverified')
  }
  const values = new Set(classification_evidence.map((item) => item.value))
  if ([...values].some((value) => typeof value !== 'boolean')) return pending('classification value is invalid')
  if (values.size !== 1) return { status: 'conflict', value: null, reason: 'verified sources disagree on classification' }
  return { status: 'verified', value: [...values][0], reason: null }
}

export function buildOverseasResearchIndex({ roster, sourceRows, crosswalk, evidenceManifest, nationalityResolutions = [], seasonSources = OVERSEAS_RESEARCH_SOURCE_INDEX }) {
  if (!Array.isArray(roster) || !Array.isArray(sourceRows) || !Array.isArray(crosswalk)) throw new Error('Roster, source rows, and crosswalk must be arrays.')
  const aliasOwners = new Map()
  const rosterById = new Map(roster.map((player) => [player.source_player_id.toLowerCase(), player]))
  for (const player of roster) {
    const cross = crosswalk.find((row) => String(row.cricsheet_id || '').toLowerCase() === player.source_player_id.toLowerCase())
    for (const alias of [player.full_name, cross?.name, cross?.full_name].filter(Boolean)) {
      const key = normalizePlayerName(alias)
      if (!aliasOwners.has(key)) aliasOwners.set(key, new Set())
      aliasOwners.get(key).add(player.source_player_id.toLowerCase())
    }
  }

  const rowHits = new Map(roster.map((player) => [player.source_player_id.toLowerCase(), []]))
  for (const sourceRow of sourceRows) {
    const owners = aliasOwners.get(normalizePlayerName(sourceRow.player_name)) || new Set()
    for (const id of owners) rowHits.get(id).push({ row: sourceRow, identity_ambiguous: owners.size !== 1 })
  }

  const evidenceById = new Map((evidenceManifest?.records || []).map((record) => [record.source_player_id.toLowerCase(), record.fields?.is_overseas]))
  const nationalityById = new Map((evidenceManifest?.records || []).map((record) => [record.source_player_id.toLowerCase(), record.fields?.nationality]))
  const resolutionById = new Map(nationalityResolutions.map((item) => [String(item.cricsheet_id).toLowerCase(), item]))
  const records = roster.map((player) => {
    const id = player.source_player_id.toLowerCase()
    const hits = rowHits.get(id) || []
    const identityAmbiguous = hits.some((hit) => hit.identity_ambiguous)
    const ambiguousRows = hits.length > 1
    const matched = hits.length === 1 && !identityAmbiguous
    const overseas = evidenceById.get(id)
    const oldNationality = nationalityById.get(id)
    const resolution = resolutionById.get(id)
    const candidate = matched ? hits[0].row : null
    const datasetCountry = candidate ? normalizeNationality(candidate.nationality) : null
    const existingCountry = normalizeNationality(oldNationality?.value)
    const acceptedCountry = resolution?.accepted_nationality || existingCountry
    const normalizedAcceptedCountry = normalizeNationality(acceptedCountry)
    const policyValue = classifyNationality(acceptedCountry)
    const countryDisagrees = Boolean(candidate && datasetCountry && existingCountry && datasetCountry !== existingCountry)
    const nationalityMatchStatus = resolution?.status
      || (ambiguousRows || identityAmbiguous ? 'fallback_existing_evidence_ambiguous_dataset_match'
        : !candidate ? 'fallback_existing_id_linked_evidence'
          : datasetCountry && datasetCountry === existingCountry ? 'dataset_agrees_with_id_linked_evidence'
            : countryDisagrees ? 'conflict_unresolved' : 'dataset_country_unrecognized')
    const candidateMismatch = Boolean(candidate && overseas?.latest_ipl_season_status === 'verified'
      && overseas.latest_ipl_season !== candidate.candidate_latest_season)
    return {
      player_id: player.id,
      player_name: player.full_name,
      cricsheet_id: player.source_player_id,
      source_match_status: identityAmbiguous ? 'ambiguous_identity' : ambiguousRows ? 'ambiguous_source_rows' : matched ? 'matched' : 'unmatched',
      source_row_numbers: hits.map((hit) => hit.row.source_row),
      candidate_latest_season: candidate?.candidate_latest_season ?? null,
      candidate_season_range: candidate?.season_range ?? null,
      candidate_matches: candidate?.matches ?? null,
      candidate_runs: candidate?.runs ?? null,
      candidate_wickets: candidate?.wickets ?? null,
      candidate_franchises: candidate?.franchises ?? [],
      candidate_nationality_or_source_label: candidate?.nationality ?? null,
      candidate_nationality_normalized: datasetCountry,
      candidate_nationality_source_row: candidate?.source_row ?? null,
      candidate_nationality_match_method: candidate
        ? normalizePlayerName(candidate.player_name) === normalizePlayerName(player.full_name)
          ? 'exact roster name' : 'exact alias via Cricsheet-ID crosswalk'
        : null,
      nationality_match_status: nationalityMatchStatus,
      nationality_conflict_status: countryDisagrees ? (resolution ? 'resolved' : 'pending') : 'none',
      nationality_resolution_source_url: resolution?.source_url ?? null,
      nationality_resolution_supporting_source_urls: resolution?.supporting_source_urls ?? [],
      nationality_resolution_evidence: resolution?.evidence ?? null,
      accepted_nationality: acceptedCountry,
      normalized_nationality: normalizedAcceptedCountry,
      policy_is_overseas_candidate: policyValue,
      nationality_source_url: resolution?.source_url || oldNationality?.source_url || null,
      nationality_confidence: resolution ? 'high' : oldNationality?.confidence || 'none',
      latest_season_status: overseas?.latest_ipl_season_status || 'pending',
      latest_season: overseas?.latest_ipl_season ?? null,
      latest_season_source_url: overseas?.latest_ipl_season_source_url ?? null,
      latest_season_evidence: overseas?.latest_ipl_season_evidence ?? null,
      classification_status: policyValue === null ? 'pending' : 'verified',
      is_overseas: policyValue,
      classification_source_url: resolution?.source_url || oldNationality?.source_url || null,
      classification_evidence: policyValue === null ? null : `Arena nationality policy applied to ${normalizedAcceptedCountry}. The supplied dataset match status is ${nationalityMatchStatus}.`,
      classification_confidence: resolution ? 'high' : oldNationality?.confidence || 'none',
      source_candidate_conflicts_with_verified_season: candidateMismatch,
      unresolved_conflict: overseas?.status === 'conflict' || candidateMismatch,
    }
  })
  const candidateSeasonCounts = {}
  for (const record of records) {
    if (record.source_match_status === 'matched' && Number.isInteger(record.candidate_latest_season)) {
      candidateSeasonCounts[record.candidate_latest_season] = (candidateSeasonCounts[record.candidate_latest_season] || 0) + 1
    }
  }
  const counts = records.reduce((result, record) => {
    result[record.source_match_status] = (result[record.source_match_status] || 0) + 1
    result.classification[record.classification_status] = (result.classification[record.classification_status] || 0) + 1
    return result
  }, { matched: 0, ambiguous_identity: 0, ambiguous_source_rows: 0, unmatched: 0, classification: { verified: 0, pending: 0, conflict: 0 } })
  return {
    schema_version: 1,
    purpose: 'Bulk research index: nationality classifications follow the Arena policy using exact-ID nationality evidence, with supplied dataset matching and conflicts disclosed. Season ranges remain candidate leads only.',
    generated_at: '2026-12-29',
    roster_records: records.length,
    supplied_dataset: {
      path: 'data/research-snapshots/user-supplied-ipl-player-summary.tsv',
      row_count: sourceRows.length,
      source_identification: 'Not present in the supplied text; publisher and original URL are unknown.',
      license: 'Not stated in the supplied text.',
      reliability: 'Unverified player-summary data. It may provide candidate aliases, career totals, franchise history, and a season-range lead only.',
      classification_evidence_eligible: false,
      latest_season_evidence_eligible: false,
      sample_reconciliation: {
        source_row: 'A Chandila',
        official_reference_url: 'https://www.iplt20.com/players/a06eb57c-99b2-4962-91c0-00d49165161d/ajit-chandila-24819/stats',
        result: 'Official IPL stats agree with the supplied row on 12 career matches, 4 runs, 11 wickets, Rajasthan Royals, and seasons 2012–2013. This checks one sample only and does not identify or license the supplied dataset.',
      },
      nationality_use: 'Under the Arena nationality policy, recognized India means Domestic and every other recognized nationality means Overseas. This dataset is not proven licensed or authoritative; raw labels are matching/reconciliation leads, not independently verified nationality evidence. The literal label Overseas is not a country.',
    },
    name_crosswalk: {
      path: 'data/research-snapshots/iplt20players-players-v1.csv',
      identity_key: 'Exact Cricsheet ID; names from this crosswalk are aliases, not classification evidence.',
      license: 'CC BY 4.0; attribution to iplt20players.com is required.',
    },
    source_index: seasonSources,
    candidate_latest_season_counts: candidateSeasonCounts,
    counts,
    records,
  }
}

async function main() {
  const inputPath = resolve(process.argv[2] || 'data/research-snapshots/user-supplied-ipl-player-summary.tsv')
  const outputPath = resolve(process.argv[3] || 'data/overseas-classification-research-index.json')
  const [raw, rosterText, manifestText, crosswalkText, resolutionsText] = await Promise.all([
    readFile(inputPath, 'utf8'),
    readFile('data/player-roster.expected.json', 'utf8'),
    readFile('data/player-eligibility-evidence.json', 'utf8'),
    readFile('data/research-snapshots/iplt20players-players-v1.csv', 'utf8'),
    readFile('data/research-snapshots/nationality-conflict-resolutions.json', 'utf8'),
  ])
  const lines = crosswalkText.trim().split(/\r?\n/)
  const headers = lines.shift().split(',')
  const crosswalk = lines.map((line) => {
    const columns = line.split(',')
    return Object.fromEntries(headers.map((header, index) => [header, columns[index] || '']))
  })
  const index = buildOverseasResearchIndex({
    roster: JSON.parse(rosterText),
    sourceRows: parsePlayerSummaryTsv(raw),
    crosswalk,
    evidenceManifest: JSON.parse(manifestText),
    nationalityResolutions: JSON.parse(resolutionsText),
  })
  await writeFile(outputPath, `${JSON.stringify(index, null, 2)}\n`)
  console.log(JSON.stringify({ output: outputPath, roster_records: index.roster_records, counts: index.counts, candidate_latest_season_counts: index.candidate_latest_season_counts }, null, 2))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(`Bulk overseas research index rejected: ${error.message}`)
    process.exitCode = 1
  })
}
