import { readdir, readFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

function isIplMatch(match) {
  const eventName = match?.info?.event?.name
  return typeof eventName === 'string' && /^(?:indian premier league|ipl)(?:\b|$)/i.test(eventName.trim())
}

function validateRoster(roster) {
  if (!Array.isArray(roster) || roster.length === 0) throw new Error('Expected roster must be a non-empty JSON array.')
  const ids = new Set()
  const sourceIds = new Set()
  for (const row of roster) {
    if (!row?.id || !row?.full_name || !/^[0-9a-f]{8}$/i.test(String(row.source_player_id || ''))) {
      throw new Error('Every expected roster row needs id, full_name, and an 8-character Cricsheet source_player_id.')
    }
    const sourceId = String(row.source_player_id).toLowerCase()
    if (ids.has(row.id) || sourceIds.has(sourceId)) throw new Error('Expected roster contains duplicate player or Cricsheet IDs.')
    ids.add(row.id)
    sourceIds.add(sourceId)
  }
  return new Map(roster.map((row) => [String(row.source_player_id).toLowerCase(), row]))
}

/** Count each player once per official Cricsheet IPL match, using registry IDs. */
export function countCricsheetIplAppearances(matches, roster) {
  if (!Array.isArray(matches) || matches.length === 0) throw new Error('No Cricsheet JSON matches were supplied.')
  const bySourceId = validateRoster(roster)
  const counts = new Map()
  const matchKeys = new Set()
  let matchCount = 0

  for (const { file, data } of matches) {
    if (!isIplMatch(data)) continue
    const info = data.info
    if (!info.players || !info.registry?.people || !Array.isArray(info.dates) || !Array.isArray(info.teams)) {
      throw new Error(`${file}: IPL match is missing players, registry, dates, or teams.`)
    }
    const event = info.event || {}
    const matchKey = [
      event.name,
      event.match_number ?? '',
      [...info.dates].sort().join(','),
      [...info.teams].sort().join(','),
      info.venue || '',
    ].join('|').toLocaleLowerCase()
    if (matchKeys.has(matchKey)) throw new Error(`Duplicate IPL match detected: ${file}`)
    matchKeys.add(matchKey)

    const people = new Map(Object.entries(info.registry.people).map(([name, id]) => [name, String(id).toLowerCase()]))
    const participants = new Set()
    for (const teamPlayers of Object.values(info.players)) {
      if (!Array.isArray(teamPlayers)) throw new Error(`${file}: team player list is not an array.`)
      for (const name of teamPlayers) {
        const sourceId = people.get(name)
        if (!sourceId) throw new Error(`${file}: Cricsheet registry is missing player ${name}.`)
        participants.add(sourceId)
      }
    }
    for (const sourceId of participants) {
      if (bySourceId.has(sourceId)) counts.set(sourceId, (counts.get(sourceId) || 0) + 1)
    }
    matchCount += 1
  }

  if (matchCount === 0) throw new Error('No Indian Premier League JSON matches were found in the supplied directory.')
  const players = roster.map((row) => {
    const count = counts.get(String(row.source_player_id).toLowerCase())
    return { ...row, ipl_appearances: count ?? null }
  })
  return {
    source: 'Cricsheet IPL JSON match participant lists',
    source_url: 'https://cricsheet.org/matches/',
    match_count: matchCount,
    matched_roster_count: players.filter((row) => row.ipl_appearances !== null).length,
    unmatched_players: players.filter((row) => row.ipl_appearances === null).map((row) => ({ id: row.id, full_name: row.full_name, source_player_id: row.source_player_id })),
    players,
  }
}

async function collectJsonFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(directory, entry.name)
    if (entry.isDirectory()) return collectJsonFiles(path)
    return entry.isFile() && extname(entry.name).toLowerCase() === '.json' ? [path] : []
  }))
  return nested.flat().sort()
}

async function main() {
  const [, , directory, rosterPath = 'data/player-roster.expected.json'] = process.argv
  if (!directory || directory === '--help') {
    console.log('Usage: node scripts/count-cricsheet-ipl-appearances.mjs <extracted-cricsheet-json-directory> [expected-roster.json]')
    console.log('Reads local JSON only; it never connects to or writes to Supabase.')
    return
  }
  const roster = JSON.parse(await readFile(rosterPath, 'utf8'))
  const files = await collectJsonFiles(resolve(directory))
  const matches = await Promise.all(files.map(async (file) => ({ file, data: JSON.parse(await readFile(file, 'utf8')) })))
  const result = countCricsheetIplAppearances(matches, roster)
  console.log(JSON.stringify(result, null, 2))
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error(`Cricsheet appearance count rejected: ${error.message}`)
    process.exitCode = 1
  })
}
