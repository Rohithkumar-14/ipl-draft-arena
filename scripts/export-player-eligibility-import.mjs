import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export function buildEligibilityImportRecords(manifest) {
  if (!manifest?.import_ready || !Array.isArray(manifest.records)) {
    throw new Error('Eligibility evidence manifest is not import-ready.')
  }
  if (manifest.conflicts?.some((conflict) => conflict.status === 'pending'
    && ['nationality', 'is_overseas', 'ipl_appearances', 'is_wicketkeeper'].includes(conflict.field))) {
    throw new Error('Unresolved required-field conflicts prevent import export.')
  }

  return manifest.records.map((record, index) => {
    const fields = record.fields
    for (const field of ['nationality', 'ipl_appearances', 'is_overseas', 'is_wicketkeeper']) {
      if (fields?.[field]?.status !== 'verified') {
        throw new Error(`Record ${index + 1}: required field ${field} is not verified.`)
      }
    }
    const classification = fields.is_overseas
    const overseasClassification = {
      status: 'verified',
      is_overseas: classification.value,
      evidence: [{
        is_overseas: classification.value,
        source_url: classification.source_url,
        evidence: classification.evidence,
      }],
    }
    if (classification.latest_ipl_season_status === 'verified') {
      overseasClassification.latest_ipl_season = classification.latest_ipl_season
      overseasClassification.latest_ipl_season_source_url = classification.latest_ipl_season_source_url
      overseasClassification.latest_ipl_season_evidence = classification.latest_ipl_season_evidence
    }
    return {
      id: record.id,
      full_name: record.full_name,
      nationality: fields.nationality.value,
      ipl_appearances: fields.ipl_appearances.value,
      is_overseas: classification.value,
      overseas_classification: overseasClassification,
      is_wicketkeeper: fields.is_wicketkeeper.value,
      reviewed_at: `${manifest.generated_at}T00:00:00.000Z`,
      sources: {
        nationality: fields.nationality.source_url,
        ipl_appearances: fields.ipl_appearances.source_url,
        is_overseas: classification.source_url,
        is_wicketkeeper: fields.is_wicketkeeper.source_url,
      },
      confidence: {
        nationality: fields.nationality.confidence,
        ipl_appearances: fields.ipl_appearances.confidence,
        is_overseas: classification.confidence,
        is_wicketkeeper: fields.is_wicketkeeper.confidence,
      },
    }
  })
}

async function main() {
  const manifestPath = resolve(process.argv[2] || 'data/player-eligibility-evidence.json')
  const outputPath = resolve(process.argv[3] || 'data/player-eligibility.import.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  const records = buildEligibilityImportRecords(manifest)
  await writeFile(outputPath, `${JSON.stringify(records, null, 2)}\n`)
  console.log(JSON.stringify({ output: outputPath, records: records.length }, null, 2))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Eligibility import export rejected: ${error.message}`)
    process.exitCode = 1
  })
}
