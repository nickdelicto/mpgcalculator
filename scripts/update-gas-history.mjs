#!/usr/bin/env node
/**
 * Saves the full weekly U.S. average retail price history from the EIA. No API key needed.
 *   - regular gasoline, series EMM_EPMR_PTE_NUS_DPG (1990→now) → data/eia-us-weekly(.live).json
 *   - on-highway diesel, series EMD_EPD2D_PTE_NUS_DPG (1994→now) → data/eia-us-diesel-weekly(.live).json
 * Used by /gas-prices/history, /diesel-prices and the holiday reports.
 *
 *   node scripts/update-gas-history.mjs            (live files, git-ignored; run weekly by update-gas-prices.mjs)
 *   node scripts/update-gas-history.mjs --baseline (committed fallbacks)
 */
import { writeFileSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DATA = join(dirname(fileURLToPath(import.meta.url)), '..', 'data')
const BASELINE = process.argv.includes('--baseline')
const MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 }
const SERIES = [
  { series: 'EMM_EPMR_PTE_NUS_DPG', file: 'eia-us-weekly', min: 1500, max: 10, label: 'U.S. Energy Information Administration (EIA), weekly U.S. regular gasoline retail price' },
  { series: 'EMD_EPD2D_PTE_NUS_DPG', file: 'eia-us-diesel-weekly', min: 1400, max: 12, label: 'U.S. Energy Information Administration (EIA), weekly U.S. on-highway diesel retail price (all types)' },
]

async function save({ series, file, min, max, label }) {
  const source = `https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=pet&s=${series.toLowerCase()}&f=w`
  const out = join(DATA, `${file}${BASELINE ? '' : '.live'}.json`)
  const res = await fetch(source, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; gas-history-updater)' } })
  if (!res.ok) throw new Error(`EIA ${series} fetch failed: HTTP ${res.status}`)
  const text = (await res.text()).replace(/<[^>]+>/g, '|').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ')
  const cells = text.split('|').map((s) => s.trim()).filter(Boolean)

  const weeks = []
  let year = null, md = null
  for (const c of cells) {
    const ym = c.match(/^(\d{4})-(\w{3})$/)
    if (ym && MONTHS[ym[2]]) { year = ym[1]; md = null; continue }
    if (year && /^\d{2}\/\d{2}$/.test(c)) { md = c; continue }
    if (year && md && /^\d{1,2}\.\d{3}$/.test(c)) {
      const [m, d] = md.split('/')
      weeks.push([`${year}-${m}-${d}`, Number(c)])
      md = null
    }
  }
  weeks.sort((a, b) => a[0].localeCompare(b[0]))
  const last = weeks[weeks.length - 1]
  if (weeks.length < min || !last || last[1] < 1.5 || last[1] > max) throw new Error(`Implausible ${series} history (${weeks.length} weeks, last ${last})`)

  writeFileSync(out + '.tmp', JSON.stringify({ source: label, sourceUrl: source, series, updatedAt: new Date().toISOString(), weeks }))
  renameSync(out + '.tmp', out)
  console.log(`${series}: saved ${weeks.length} weeks (${weeks[0][0]} → ${last[0]}, latest $${last[1]})`)
}

let failed = false
for (const s of SERIES) {
  try {
    await save(s)
  } catch (e) {
    console.error(e.message)
    failed = true
  }
}
if (failed) process.exit(1)
