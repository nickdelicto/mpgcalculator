#!/usr/bin/env node
/**
 * Pulls the latest weekly U.S. retail REGULAR gasoline prices and on-highway DIESEL
 * prices from the EIA (U.S. Energy Information Administration) public tables and writes
 * data/gas-prices.live.json and data/diesel-prices.live.json. No API key needed.
 *
 * Source tables: https://www.eia.gov/dnav/pet/pet_pri_gnd_a_epmr_pte_dpgal_w.htm (regular)
 *                https://www.eia.gov/dnav/pet/pet_pri_gnd_a_epd2d_pte_dpgal_w.htm (diesel, all types)
 * EIA publishes every Monday (evening ET). Run weekly via cron, e.g. Tuesday:
 *   15 11 * * 2  cd /home/delicto/apps/mpgcalculator && node scripts/update-gas-prices.mjs
 * Pages read these files at render time (ISR, 1 day), so no rebuild is needed after an update.
 *
 * Safety: if the fetch/parse fails or the numbers look wrong, the existing
 * file is left untouched and the script exits non-zero (gas) or logs an error (diesel).
 */
import { writeFileSync, readFileSync, existsSync, renameSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data')
// Writes the git-ignored live files (so server-side updates never block `git pull`).
// Pass --baseline to update the committed fallbacks data/gas-prices.json / data/diesel-prices.json instead.
const BASELINE = process.argv.includes('--baseline')
const PRODUCTS = {
  gas: {
    source: 'https://www.eia.gov/dnav/pet/pet_pri_gnd_a_epmr_pte_dpgal_w.htm',
    label: 'U.S. Energy Information Administration (EIA), weekly retail regular gasoline prices',
    file: 'gas-prices',
    max: 10,
  },
  diesel: {
    source: 'https://www.eia.gov/dnav/pet/pet_pri_gnd_a_epd2d_pte_dpgal_w.htm',
    label: 'U.S. Energy Information Administration (EIA), weekly retail on-highway diesel prices (all types)',
    file: 'diesel-prices',
    max: 12,
  },
}

// Row labels in the EIA tables → our keys (the diesel table only lists California among states)
const AREAS = {
  'U.S.': 'US',
  'East Coast (PADD1)': 'PADD1',
  'New England (PADD 1A)': 'PADD1A',
  'Central Atlantic (PADD 1B)': 'PADD1B',
  'Lower Atlantic (PADD 1C)': 'PADD1C',
  'Midwest (PADD 2)': 'PADD2',
  'Gulf Coast (PADD 3)': 'PADD3',
  'Rocky Mountain (PADD 4)': 'PADD4',
  'West Coast (PADD 5)': 'PADD5',
  'West Coast less California': 'PADD5XCA',
  California: 'CA', Colorado: 'CO', Florida: 'FL', Massachusetts: 'MA', Minnesota: 'MN',
  'New York': 'NY', Ohio: 'OH', Texas: 'TX', Washington: 'WA',
}

function toText(html) {
  return html
    .replace(/<[^>]+>/g, '|')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\|\s*(\|\s*)+/g, '|')
    .replace(/\s+/g, ' ')
}

async function update(kind) {
  const { source, label, file, max } = PRODUCTS[kind]
  const OUT = join(DATA, `${file}${BASELINE ? '' : '.live'}.json`)
  const res = await fetch(source, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; gas-price-updater)' } })
  if (!res.ok) throw new Error(`EIA ${kind} fetch failed: HTTP ${res.status}`)
  const text = toText(await res.text())
  const cells = text.split('|').map((s) => s.trim()).filter(Boolean)

  // Dates header: the run of MM/DD/YY cells right before the first "View"
  const firstView = cells.indexOf('View')
  const dates = []
  for (let i = firstView - 1; i >= 0 && /^\d{2}\/\d{2}\/\d{2}$/.test(cells[i]); i--) dates.unshift(cells[i])
  if (dates.length < 2) throw new Error(`Could not find week dates in EIA ${kind} table`)
  const isoDates = dates.map((d) => { const [m, dd, yy] = d.split('/'); return `20${yy}-${m}-${dd}` })

  const prices = {}
  const history = {}
  for (const [rowLabel, key] of Object.entries(AREAS)) {
    const i = cells.indexOf(rowLabel)
    if (i === -1) continue
    const vals = cells.slice(i + 1, i + 1 + dates.length).map(Number)
    if (vals.some((v) => !Number.isFinite(v))) continue
    history[key] = vals
    prices[key] = vals[vals.length - 1]
  }

  // Sanity checks: never overwrite good data with garbage
  if (!prices.US || prices.US < 1.5 || prices.US > max) throw new Error(`Implausible U.S. ${kind} price: ${prices.US}`)
  for (const k of ['PADD1A', 'PADD1B', 'PADD1C', 'PADD2', 'PADD3', 'PADD4', 'PADD5']) {
    if (!prices[k]) throw new Error(`Missing ${kind} region ${k}`)
  }

  const out = {
    source: label,
    sourceUrl: source,
    weekOf: isoDates[isoDates.length - 1],
    weeks: isoDates,
    prices,
    history,
    updatedAt: new Date().toISOString(),
  }

  const prevFile = existsSync(OUT) ? OUT : join(DATA, `${file}.json`)
  if (existsSync(prevFile)) {
    const prev = JSON.parse(readFileSync(prevFile, 'utf8'))
    if (prev.weekOf === out.weekOf && JSON.stringify(prev.prices) === JSON.stringify(out.prices)) {
      console.log(`No new EIA ${kind} data (still week of ${out.weekOf}). U.S. $${prices.US}`)
      return
    }
  }
  writeFileSync(OUT + '.tmp', JSON.stringify(out, null, 2) + '\n')
  renameSync(OUT + '.tmp', OUT)
  console.log(`Updated ${kind} prices: week of ${out.weekOf}, U.S. $${prices.US}, ${Object.keys(prices).length} areas`)
}

// Gas first (the weekly alerts depend on it); a diesel failure never blocks the gas update
async function main() {
  await update('gas')
  try {
    await update('diesel')
  } catch (e) {
    console.error('diesel update failed:', e.message)
  }
}

// Also refresh the full weekly U.S. gas + diesel history (separate script, own safety checks)
function refreshHistory() {
  const r = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), 'update-gas-history.mjs'), ...(BASELINE ? ['--baseline'] : [])], { encoding: 'utf8' })
  process.stdout.write(r.stdout || '')
  if (r.status !== 0) console.error('history refresh failed:', (r.stderr || '').trim())
}

main().then(refreshHistory).catch((e) => { console.error(e.message); refreshHistory(); process.exit(1) })
