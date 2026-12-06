import { readFileSync } from 'fs'
import path from 'path'
import { getGasPrices, statePrice, STATE_NAMES, type GasPrices } from '../road-trip-cost/lib'

// Server-only readers for the weekly diesel table, the full weekly U.S. price histories,
// the EIA state motor fuel tax table and the EIA-861 average residential bill table.
// *.live.json files are written by cron scripts on the server; *.json are committed fallbacks.

function readData<T>(files: string[]): T | null {
  for (const f of files) {
    try {
      return JSON.parse(readFileSync(path.join(process.cwd(), 'data', f), 'utf8')) as T
    } catch {
      // try next
    }
  }
  return null
}

export type Week = [string, number]

export function getDieselPrices(): GasPrices {
  const d = readData<GasPrices>(['diesel-prices.live.json', 'diesel-prices.json'])
  if (d) return d
  return { source: 'EIA', sourceUrl: 'https://www.eia.gov/dnav/pet/pet_pri_gnd_a_epd2d_pte_dpgal_w.htm', weekOf: '2026-11-30', weeks: ['2026-11-30'], prices: { US: 5.474 }, history: {} }
}

/** Full weekly U.S. average history: regular gas (1990→) or diesel (1994→). */
export function getUsHistory(kind: 'gas' | 'diesel' = 'gas'): Week[] {
  const base = kind === 'gas' ? 'eia-us-weekly' : 'eia-us-diesel-weekly'
  return readData<{ weeks: Week[] }>([`${base}.live.json`, `${base}.json`])?.weeks ?? []
}

export interface GasTaxes {
  source: string
  sourceUrl: string
  effective: string
  note: string
  federal: { gas: number; diesel: number }
  stateAverage: { gas: number; diesel: number }
  states: Record<string, { gas: number; diesel: number }>
}
export function getGasTaxes(): GasTaxes {
  return readData<GasTaxes>(['gas-taxes.json'])!
}

export interface ElectricBills {
  source: string
  sourceUrl: string
  year: number
  released: string
  prevYear: number
  states: Record<string, { customers: number; kwh: number; cents: number; bill: number }>
  prevStates: Record<string, { customers: number; kwh: number; cents: number; bill: number }>
}
export function getElectricBills(): ElectricBills {
  return readData<ElectricBills>(['electricity-bills.json'])!
}

/** Diesel for a state: its own EIA series (only California), else its region, else U.S. */
export function stateDiesel(ab: string) {
  const d = getDieselPrices()
  const sp = statePrice(d, ab)
  const hist = d.history?.[sp.key] ?? []
  return { ...sp, weekOf: d.weekOf, prev: hist.length > 1 ? hist[hist.length - 2] : null }
}

// ---------- analysis computed from our own EIA data ----------

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** Price on the week closest to `iso` (searching back up to 10 days). */
function priceNear(weeks: Week[], iso: string): Week | null {
  const t = Date.parse(iso + 'T00:00:00Z')
  let best: Week | null = null
  for (const w of weeks) {
    const dt = Date.parse(w[0] + 'T00:00:00Z')
    if (dt <= t + 3 * 86400000 && t - dt <= 10 * 86400000) best = w
  }
  return best
}

export function marketMoves(kind: 'gas' | 'diesel' = 'gas') {
  const weeks = getUsHistory(kind)
  const latest = weeks[weeks.length - 1]
  const prev = weeks[weeks.length - 2]
  const fourAgo = weeks[weeks.length - 5]
  const yearAgoIso = new Date(Date.parse(latest[0] + 'T00:00:00Z') - 364 * 86400000).toISOString().slice(0, 10)
  const yearAgo = priceNear(weeks, yearAgoIso)
  // Longest run of weekly moves in the same direction, ending this week
  let streak = 0
  const dir = Math.sign(latest[1] - prev[1])
  for (let i = weeks.length - 1; i > 0 && dir !== 0; i--) {
    if (Math.sign(weeks[i][1] - weeks[i - 1][1]) === dir) streak++
    else break
  }
  // 52-week high and low
  const lastYear = weeks.filter((w) => w[0] > yearAgoIso)
  const hi = lastYear.reduce((a, b) => (b[1] > a[1] ? b : a))
  const lo = lastYear.reduce((a, b) => (b[1] < a[1] ? b : a))
  return { latest, prev, fourAgo, yearAgo, weekChange: latest[1] - prev[1], fourWeekChange: latest[1] - fourAgo[1], yearChange: yearAgo ? latest[1] - yearAgo[1] : null, streak, dir, hi, lo }
}

const REGIONS: { key: string; name: string }[] = [
  { key: 'PADD1A', name: 'New England' }, { key: 'PADD1B', name: 'Central Atlantic' }, { key: 'PADD1C', name: 'Lower Atlantic' },
  { key: 'PADD2', name: 'Midwest' }, { key: 'PADD3', name: 'Gulf Coast' }, { key: 'PADD4', name: 'Rocky Mountain' },
  { key: 'PADD5XCA', name: 'West Coast outside California' }, { key: 'CA', name: 'California' },
]
/** Week-over-week change for each EIA region, biggest drop first. */
export function regionMoves(kind: 'gas' | 'diesel' = 'gas') {
  const g = kind === 'gas' ? getGasPrices() : getDieselPrices()
  return REGIONS.map((r) => {
    const h = g.history?.[r.key] ?? []
    if (h.length < 2) return null
    return { ...r, price: h[h.length - 1], change: h[h.length - 1] - h[h.length - 2], sixWeek: h[h.length - 1] - h[0] }
  })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.change - b.change)
}
export const REGION_LIST = REGIONS

/**
 * Seasonal pattern: for every past year, the average price in month M vs the average in
 * the following month, from our weekly history. Returns how often prices fell and the
 * median change, so we can say what usually happens next without guessing.
 */
export function seasonalNextMonth(kind: 'gas' | 'diesel' = 'gas', month?: number) {
  const weeks = getUsHistory(kind)
  const latest = weeks[weeks.length - 1]
  const m = month ?? Number(latest[0].slice(5, 7)) // 1-12
  const next = (m % 12) + 1
  const thisYear = Number(latest[0].slice(0, 4))
  const byMonth = new Map<string, number[]>()
  for (const [d, p] of weeks) {
    const k = d.slice(0, 7)
    if (!byMonth.has(k)) byMonth.set(k, [])
    byMonth.get(k)!.push(p)
  }
  const pad = (n: number) => String(n).padStart(2, '0')
  const changes: { year: number; pct: number }[] = []
  const latestMonth = latest[0].slice(0, 7)
  for (let y = Number(weeks[0][0].slice(0, 4)); y <= thisYear; y++) {
    const a = byMonth.get(`${y}-${pad(m)}`)
    const ny = next === 1 ? y + 1 : y
    const bKey = `${ny}-${pad(next)}`
    const b = byMonth.get(bKey)
    // only finished month pairs (the second month must be before the current month)
    if (!a || !b || a.length < 3 || b.length < 3 || bKey >= latestMonth) continue
    changes.push({ year: y, pct: ((avg(b) - avg(a)) / avg(a)) * 100 })
  }
  const sorted = [...changes].map((c) => c.pct).sort((a, b) => a - b)
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0
  const down = changes.filter((c) => c.pct < 0).length
  return { from: MONTH_NAMES[m - 1], to: MONTH_NAMES[next - 1], years: changes.length, down, median, firstYear: changes[0]?.year, lastYear: changes[changes.length - 1]?.year }
}

/** Yearly averages / lows / highs from the weekly history (complete and current year). */
export function yearlyStats(kind: 'gas' | 'diesel' = 'gas') {
  const weeks = getUsHistory(kind)
  const years = new Map<number, Week[]>()
  for (const w of weeks) {
    const y = Number(w[0].slice(0, 4))
    if (!years.has(y)) years.set(y, [])
    years.get(y)!.push(w)
  }
  return [...years.entries()].map(([year, ws]) => ({
    year,
    weeks: ws.length,
    avg: avg(ws.map((w) => w[1])),
    low: ws.reduce((a, b) => (b[1] < a[1] ? b : a)),
    high: ws.reduce((a, b) => (b[1] > a[1] ? b : a)),
  }))
}

export const stateName = (ab: string) => STATE_NAMES[ab] ?? ab

/** Latest monthly EIA average residential electricity price by state (Electric Power Monthly 5.6.A). */
export function getElecMonthly() {
  return readData<{ period: string; sourceUrl: string; centsPerKwh: Record<string, number>; prevPeriod: string | null; prevCentsPerKwh: Record<string, number> }>(['electricity-prices.live.json', 'electricity-prices.json'])!
}
