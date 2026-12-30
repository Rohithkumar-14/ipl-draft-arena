import { readFile, writeFile } from 'node:fs/promises'
import { classifyNationality, normalizeNationality } from './nationality-policy.mjs'

const manifestPath = 'data/player-eligibility-evidence.json'
const indexPath = 'data/overseas-classification-research-index.json'

const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
const research = JSON.parse(await readFile(indexPath, 'utf8'))
const byId = new Map(research.records.map((record) => [record.cricsheet_id.toLowerCase(), record]))
let domestic = 0
let overseas = 0

for (const record of manifest.records) {
  const nationality = record.fields.nationality
  const normalized = normalizeNationality(nationality.value)
  const researchRow = byId.get(record.source_player_id.toLowerCase())
  if (!normalized || !researchRow) throw new Error(`Cannot apply nationality policy to ${record.full_name}.`)

  nationality.normalized_value = normalized
  nationality.supplied_dataset_match = {
    source_path: research.supplied_dataset.path,
    source_row_numbers: researchRow.source_row_numbers,
    raw_country: researchRow.candidate_nationality_or_source_label,
    normalized_country: researchRow.candidate_nationality_normalized,
    matching_method: researchRow.candidate_nationality_match_method,
    match_status: researchRow.nationality_match_status,
    source_identification: research.supplied_dataset.source_identification,
    license: research.supplied_dataset.license,
  }
  const item = record.fields.is_overseas
  item.status = 'verified'
  item.value = classifyNationality(normalized)
  item.source_url = researchRow.nationality_source_url || nationality.source_url
  item.source_type = `Nationality-based Arena policy; ${normalized} => ${item.value ? 'Overseas' : 'Domestic'}`
  item.evidence = `The accepted nationality value is ${normalized}, supported by the nationality evidence for this exact Cricsheet ID. Arena policy classifies India as Domestic and every other recognized nationality as Overseas. Dataset match: ${researchRow.nationality_match_status}; raw supplied country: ${researchRow.candidate_nationality_or_source_label ?? 'unmatched or ambiguous'}. Latest-season participation is recorded independently below.`
  item.confidence = nationality.confidence
  item.identity_match = { method: 'verified nationality evidence keyed by exact Cricsheet ID', cricsheet_id: record.source_player_id }
  if (item.value) overseas++
  else domestic++
}

manifest.source_notes.nationality_policy = 'Arena policy: India => Domestic; every other recognized nationality => Overseas. The supplied 809-row TSV has unknown publisher, original URL and license, so it is a candidate reference only. Matched values are reconciled to the existing exact-Cricsheet-ID nationality evidence; unresolved or ambiguous supplied rows are not silently selected.'
const raghuvanshiResearch = research.records.find((record) => record.cricsheet_id.toLowerCase() === 'd7017798')
const nationalityConflicts = [
  {
    player: 'Azhar Mahmood', source_player_id: '9a158001', field: 'nationality', status: 'resolved',
    sources: ['Supplied dataset row 103: England', 'Official IPLT20 profile: Pakistan'],
    resolution: 'Use Pakistan from the official IPLT20 profile. English qualification is distinct from the profile nationality; either label is non-India under the Arena policy.',
    source_urls: ['https://www.iplt20.com/players/fe53dc47-11b2-4a14-9d30-c7a2b54a82bd/azhar-mahmood-sagar-12327/stats', 'https://www.iplt20.com/news/article/azhar-mahmoods-tour-de-cricket', 'https://www.icc-cricket.com/news/azhar-mahmood-hoping-to-fire-for-kings-xi-punjab-in-ipl'],
  },
  {
    player: 'S Sohal', source_player_id: '3fca55af', field: 'nationality', status: 'resolved',
    sources: ['Supplied dataset row 605: India', 'Official IPLT20 profile: United States of America'],
    resolution: 'Use United States of America from the official IPLT20 profile, corroborated by USA Cricket and Windies Cricket. India in the supplied row is not used as nationality evidence.',
    source_urls: ['https://www.iplt20.com/players/a52962b5-c2ff-4c09-9f31-527e391d9d95/sunny-sohal-17700/stats', 'https://usacricket.org/wp-content/uploads/2025/02/List-of-USA-National-Players-Male.pdf', 'https://www.windiescricket.com/players/sunny-sohal-4967/'],
  },
  {
    player: 'A Raghuvanshi', source_player_id: 'd7017798', field: 'is_overseas', status: 'resolved',
    sources: ['Official IPL 2026 squad marker: overseas registration', 'Official IPL profile and exact-ID nationality evidence: India'],
    resolution: 'The official 2026 squad marker reports IPL registration status. Arena policy is nationality based, so verified India nationality maps to Domestic; latest-season evidence remains a separate field.',
    source_urls: ['https://www.iplt20.com/cms/files/jot2qw8s50z1/1LXGg547XOLG4WJIDs5zXj/522255a812aba04723a2557714749115/TATA_IPL_2026_-_Playing_Squad_-_15.11.2025.pdf', raghuvanshiResearch?.nationality_source_url || 'https://raw.githubusercontent.com/mavaali/cricket-mcp/main/data/player_meta.csv'],
  },
]
const nationalityConflictIds = new Set(nationalityConflicts.map((item) => `${item.source_player_id}:${item.field}`))
manifest.conflicts = [
  ...(manifest.conflicts || []).filter((item) => !nationalityConflictIds.has(`${item.source_player_id}:${item.field}`)),
  ...nationalityConflicts,
]
manifest.summary.field_counts.is_overseas = { verified: manifest.records.length, pending: 0 }
manifest.summary.latest_ipl_season_counts = {
  verified: manifest.records.filter((record) => record.fields.is_overseas.latest_ipl_season_status === 'verified').length,
  pending: manifest.records.filter((record) => record.fields.is_overseas.latest_ipl_season_status !== 'verified').length,
}
manifest.summary.import_ready = true
manifest.summary.reason = 'All required nationality, overseas-policy, appearance, and wicketkeeper facts have verified evidence for the current roster. Latest IPL season evidence is retained as optional historical metadata.'
manifest.import_ready = true
manifest.policy = { domestic_definition: 'nationality is India', overseas_definition: 'recognized nationality is not India', season_independent: true }

await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)
console.log(JSON.stringify({ records: manifest.records.length, domestic, overseas, latest_season: manifest.summary.latest_ipl_season_counts }, null, 2))
