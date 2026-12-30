import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = process.cwd()
const evidencePath = resolve(root, 'data/player-eligibility-evidence.json')
const appearancePath = resolve(root, 'data/player-ipl-appearances.cricsheet.json')
const [evidence, appearance] = await Promise.all([
  readFile(evidencePath, 'utf8').then(JSON.parse),
  readFile(appearancePath, 'utf8').then(JSON.parse),
])
const counts = new Map(appearance.records.map((record) => [record.id, record.ipl_appearances]))
for (const record of evidence.records) {
  if (!counts.has(record.id)) throw new Error(`No appearance snapshot row for ${record.id}`)
  record.ipl_appearances = counts.get(record.id)
  record.fields.ipl_appearances.value = record.ipl_appearances
  if (!record.fields.is_overseas.latest_ipl_season_status) {
    record.fields.is_overseas.latest_ipl_season_status = 'pending'
    record.fields.is_overseas.latest_ipl_season = null
    record.fields.is_overseas.latest_ipl_season_source_url = null
    record.fields.is_overseas.latest_ipl_season_evidence = null
  }
  if (record.full_name === 'D Wiese') {
    record.fields.nationality = {
      ...record.fields.nationality,
      status: 'verified',
      value: 'Namibia',
      source_url: 'https://www.cricbuzz.com/cricket-news/130753/david-wiese-retires-from-international-cricket-cricbuzzcom',
      source_type: 'Cricbuzz international retirement report, cross-checked against ICC career history',
      evidence: 'Convention: nationality is the most recent senior international team represented. Cricbuzz reports Wiese retired after his final Namibia match in June 2024; ICC describes his earlier South Africa career and later Namibia representation. Namibia is therefore the documented latest international representation, not a claim about birthplace or citizenship.',
      confidence: 'high',
      identity_match: {
        method: 'Cricsheet roster identity cross-checked by player name and international career chronology',
        cricsheet_id: record.source_player_id,
      },
    }
  }
}
const conflictSources = {
  'RV Uthappa': [
    'https://raw.githubusercontent.com/mavaali/cricket-mcp/main/data/player_meta.csv',
    'https://raw.githubusercontent.com/iplt20players/ipl-auction-dataset/main/players.csv',
    'https://www.iplt20.com/news/article/warrior-uthappa-picked-in-india-squad',
  ],
  'KL Rahul': [
    'https://raw.githubusercontent.com/mavaali/cricket-mcp/main/data/player_meta.csv',
    'https://raw.githubusercontent.com/iplt20players/ipl-auction-dataset/main/players.csv',
    'https://documents.iplt20.com/bcci/documents/1732248356511_TATA%20IPL%202025-%20Auction%20List%20with%20RTM%20-19.11.24.pdf',
  ],
  'D Ferreira': [
    'https://raw.githubusercontent.com/mavaali/cricket-mcp/main/data/player_meta.csv',
    'https://raw.githubusercontent.com/iplt20players/ipl-auction-dataset/main/players.csv',
    'https://www.delhicapitals.in/players/23487-donovan-ferreira-profile',
  ],
  'D Wiese': [
    'https://raw.githubusercontent.com/mavaali/cricket-mcp/main/data/player_meta.csv',
    'https://raw.githubusercontent.com/iplt20players/ipl-auction-dataset/main/players.csv',
    'https://www.icc-cricket.com/media-releases/wiese-makes-the-most-of-second-crack-at-international-cricket',
    'https://www.cricbuzz.com/cricket-news/130753/david-wiese-retires-from-international-cricket-cricbuzzcom',
  ],
}
for (const conflict of evidence.conflicts) {
  conflict.source_urls = conflictSources[conflict.player]
  if (conflict.player === 'D Wiese') {
    conflict.status = 'resolved'
    conflict.resolution = 'Using the documented latest senior international representation convention, Namibia is supported by his June 2024 final international match/retirement and ICC career history. This does not classify IPL overseas status.'
  }
}
evidence.summary = {
  field_counts: Object.fromEntries(['nationality', 'is_overseas', 'is_wicketkeeper', 'ipl_appearances'].map((field) => [
    field,
    {
      verified: evidence.records.filter((record) => record.fields[field].status === 'verified').length,
      pending: evidence.records.filter((record) => record.fields[field].status === 'pending').length,
    },
  ])),
  latest_ipl_season_counts: {
    verified: evidence.records.filter((record) => record.fields.is_overseas.latest_ipl_season_status === 'verified').length,
    pending: evidence.records.filter((record) => record.fields.is_overseas.latest_ipl_season_status === 'pending').length,
  },
  import_ready: evidence.records.every((record) => ['nationality', 'is_overseas', 'ipl_appearances', 'is_wicketkeeper']
    .every((field) => record.fields[field].status === 'verified')),
  reason: 'Latest IPL season evidence is optional historical metadata; import readiness depends on verified nationality, nationality-policy classification, appearances, and wicketkeeper facts.',
}
evidence.import_ready = evidence.summary.import_ready
await writeFile(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`)
