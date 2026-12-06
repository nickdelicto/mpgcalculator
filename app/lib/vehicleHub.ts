/**
 * Data + generated copy for the model-year hub pages
 * (/vehicles/{year}-{make}-{family}-mpg, see vehicleIndexing.ts).
 *
 * Server only. Everything a hub says is computed from the EPA rows
 * (public.vehicles + vehicle_data.vehicle_extra), the weekly EIA gas/diesel
 * prices and the monthly EIA electricity price, so every hub is different and
 * every sentence is backed by a number on the page.
 */
import { readFileSync } from 'fs'
import path from 'path'
import type { Vehicle } from '../types/vehicle'
import { getGasPrices, prettyDate } from '../road-trip-cost/lib'
import { vehiclePool } from './vehicleDb'
import { familyYears, normalizeForUrl, vehicleSlug, type FamilyGroup, type VehicleIndex } from './vehicleIndexing'

export const MILES_PER_YEAR = 15000 // EPA's assumption (55% city, 45% highway)

export type Kind = 'gas' | 'hybrid' | 'phev' | 'ev' | 'diesel' | 'fcv'

export interface HubRow extends Vehicle {
  kind: Kind
  slug: string
  /** EPA engine description, e.g. "HEV", "Turbo" */
  engDscr?: string | null
}

export interface ClassStats {
  /** class name without the 2WD/4WD suffix, e.g. "Small Sport Utility Vehicle" */
  vclass: string
  label: string
  /** row-level average combined MPG (gas-based) or MPGe (EV) for the model year */
  avg: number | null
  /** average EV range (EV hubs) */
  avgRange: number | null
  models: number
  /** 1-based rank of this hub's best rating among the class's model families */
  rank: number | null
  ranked: number
  top: { group: FamilyGroup; best: number; range: number | null }[]
}

export interface Prices {
  regular: number
  regularWeekOf: string
  diesel: number | null
  dieselWeekOf: string | null
  elecCents: number
  elecPeriod: string
}

export interface HubData {
  group: FamilyGroup
  fullName: string
  rows: HubRow[]
  prev: { group: FamilyGroup; rows: HubRow[] } | null
  next: FamilyGroup | null
  years: FamilyGroup[]
  cls: ClassStats | null
  prices: Prices
}

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const x = Number(v)
  return Number.isFinite(x) ? x : null
}
export const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))
export const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`
export const usd2 = (n: number) => `$${n.toFixed(2)}`
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

export function kindOf(v: Vehicle): Kind {
  const atv = v.atvType ?? ''
  if (atv === 'EV' || v.fuelType1 === 'Electricity') return 'ev'
  if (atv.startsWith('Plug-in') || v.fuelType2 === 'Electricity') return 'phev'
  if (atv === 'FCV' || atv === 'eFCV' || v.fuelType1 === 'Hydrogen') return 'fcv'
  if (atv === 'Hybrid') return 'hybrid'
  if (atv === 'Diesel' || v.fuelType1 === 'Diesel') return 'diesel'
  return 'gas'
}

export const KIND_LABEL: Record<Kind, string> = {
  gas: 'Gas',
  hybrid: 'Hybrid',
  phev: 'Plug-in hybrid',
  ev: 'Electric',
  diesel: 'Diesel',
  fcv: 'Hydrogen fuel cell',
}

const DRIVE_SHORT: Record<string, string> = {
  'All-Wheel Drive': 'AWD',
  'Front-Wheel Drive': 'FWD',
  'Rear-Wheel Drive': 'RWD',
  '4-Wheel Drive': '4WD',
  'Part-time 4-Wheel Drive': 'Part-time 4WD',
  '4-Wheel or All-Wheel Drive': '4WD/AWD',
  '2-Wheel Drive': '2WD',
}
export const driveShort = (d: string) => DRIVE_SHORT[d] ?? d

export function engineLabel(v: HubRow): string {
  if (v.kind === 'ev') return v.evMotor ? `Electric, ${v.evMotor}` : 'Electric motor'
  if (v.kind === 'fcv') return 'Hydrogen fuel cell'
  const displ = num(v.displ)
  const parts: string[] = []
  if (displ) parts.push(`${displ.toFixed(1)}L`)
  if (v.cylinders) parts.push(`${v.cylinders}-cyl`)
  if (v.tCharger === 'T') parts.push('turbo')
  if (v.sCharger === 'S') parts.push('supercharged')
  if (v.kind === 'hybrid') parts.push('hybrid')
  if (v.kind === 'phev') parts.push('plug-in hybrid')
  if (v.kind === 'diesel') parts.push('diesel')
  return parts.join(' ') || 'n/a'
}

export const transLabel = (t: string) => t.replace(/^Automatic/, 'Auto').replace(/\s+/g, ' ')

/** EPA vclass without the drivetrain suffix ("Small Pickup Trucks 4WD" -> "Small Pickup Trucks"). */
export const classBase = (vclass: string) => vclass.replace(/\s*-?\s*(2WD|4WD|AWD)$/, '').trim()

export function classLabel(base: string): string {
  const map: Record<string, string> = {
    'Small Sport Utility Vehicle': 'small SUVs',
    'Standard Sport Utility Vehicle': 'standard SUVs',
    'Sport Utility Vehicle': 'SUVs',
    Minivan: 'minivans',
    'Two Seaters': 'two-seat sports cars',
    'Special Purpose Vehicle': 'special purpose vehicles',
    'Vans, Passenger Type': 'passenger vans',
    'Midsizel Station Wagons': 'midsize station wagons',
  }
  return map[base] ?? base.toLowerCase()
}

/** Primary efficiency number used to rank a row: combined MPG, or MPGe for EVs and fuel cells. */
export const comb = (v: Vehicle) => num(v.comb08) ?? 0
export const isElectricUnit = (k: Kind) => k === 'ev' || k === 'fcv'
export const unitOf = (k: Kind) => (isElectricUnit(k) ? 'MPGe' : 'MPG')

/** Rows that define a hub's headline MPG: gas-based rows for mixed hubs, else everything. */
export function headlineRows(rows: HubRow[]): HubRow[] {
  const gasLike = rows.filter((r) => r.kind === 'gas' || r.kind === 'hybrid' || r.kind === 'diesel')
  if (gasLike.length) return gasLike
  const phev = rows.filter((r) => r.kind === 'phev')
  if (phev.length) return phev
  return rows
}

export function phevElectricRange(v: Vehicle): number | null {
  const m = String(v.rangeA ?? '').match(/\d+(\.\d+)?/)
  return m ? Number(m[0]) : null
}

// ---------------------------------------------------------------------------
// Prices (EIA weekly gas + diesel, monthly electricity)
// ---------------------------------------------------------------------------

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

export function getHubPrices(): Prices {
  const gas = getGasPrices()
  const diesel = readData<{ weekOf: string; prices: Record<string, number> }>(['diesel-prices.live.json', 'diesel-prices.json'])
  const elec = readData<{ period: string; centsPerKwh: Record<string, number> }>(['electricity-prices.live.json', 'electricity-prices.json'])
  return {
    regular: gas.prices.US,
    regularWeekOf: gas.weekOf,
    diesel: diesel?.prices?.US ?? null,
    dieselWeekOf: diesel?.weekOf ?? null,
    elecCents: elec?.centsPerKwh?.US ?? 18,
    elecPeriod: elec?.period ?? '',
  }
}

/** Yearly cost at this week's prices, or null when we have no live price for the fuel (premium, E85, hydrogen, PHEV mix). */
export function liveAnnualCost(v: HubRow, p: Prices): number | null {
  const c = comb(v)
  if (v.kind === 'ev') {
    const kwh = num(v.combE)
    return kwh ? (MILES_PER_YEAR * kwh * p.elecCents) / 100 / 100 : null
  }
  if (!c) return null
  if (v.kind === 'diesel' && p.diesel) return (MILES_PER_YEAR / c) * p.diesel
  if ((v.kind === 'gas' || v.kind === 'hybrid') && v.fuelType1 === 'Regular Gasoline') return (MILES_PER_YEAR / c) * p.regular
  return null
}

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

const ROW_SQL = `
  SELECT v.id, v.year, v.make, v.model,
    v.vclass AS "VClass", v.trany, v.drive,
    v.displ, v.cylinders,
    v.fueltype1 AS "fuelType1", NULLIF(v.fueltype2, '') AS "fuelType2",
    v.city08, v.highway08, v.comb08,
    NULLIF(v.citya08, 0) AS "cityA08", NULLIF(v.highwaya08, 0) AS "highwayA08", NULLIF(v.comba08, 0) AS "combA08",
    v.startstop AS "startStop", v.scharger AS "sCharger", v.tcharger AS "tCharger",
    COALESCE(v.phevblended, false) AS "phevBlended",
    NULLIF(v.phevcity, 0) AS "phevCity", NULLIF(v.phevhwy, 0) AS "phevHwy", NULLIF(v.phevcomb, 0) AS "phevComb",
    NULLIF(v.co2, -1) AS co2, NULLIF(v.co2a, -1) AS "co2A",
    NULLIF(v.ghgscore, -1) AS "ghgScore", NULLIF(v.ghgscorea, -1) AS "ghgScoreA",
    NULLIF(e.atv_type, '') AS "atvType", e.ev_motor AS "evMotor", NULLIF(e.eng_dscr, '') AS "engDscr",
    NULLIF(e.range_mi, 0) AS "rangeMi", NULLIF(e.range_a, '') AS "rangeA",
    NULLIF(e.charge240, 0) AS "charge240", NULLIF(e.charge120, 0) AS "charge120",
    NULLIF(e.comb_e, 0) AS "combE", NULLIF(e.fuel_cost08, 0) AS "fuelCost08",
    e.you_save_spend AS "youSaveSpend", NULLIF(e.fe_score, -1) AS "feScore"
  FROM vehicles v
  LEFT JOIN vehicle_data.vehicle_extra e ON e.vehicle_id = v.id`

const NUMERIC_FIELDS = [
  'year', 'displ', 'cylinders', 'city08', 'highway08', 'comb08', 'cityA08', 'highwayA08', 'combA08',
  'phevCity', 'phevHwy', 'phevComb', 'co2', 'co2A', 'ghgScore', 'ghgScoreA', 'rangeMi', 'charge240',
  'charge120', 'combE', 'fuelCost08', 'youSaveSpend', 'feScore',
] as const

function toRow(r: Record<string, unknown>): HubRow {
  const out: Record<string, unknown> = { ...r }
  for (const f of NUMERIC_FIELDS) out[f] = num(r[f])
  const v = out as unknown as HubRow
  v.kind = kindOf(v)
  v.slug = vehicleSlug(v)
  return v
}

/** DB stores normalized_model as lowercase words separated by single spaces. */
const dbNormalized = (model: string) => normalizeForUrl(model).replace(/-/g, ' ')

async function loadRows(groups: FamilyGroup[]): Promise<Map<string, HubRow[]>> {
  const out = new Map<string, HubRow[]>()
  if (!groups.length) return out
  const make = groups[0].make
  const years = groups.map((g) => g.year)
  const models = [...new Set(groups.flatMap((g) => g.members.map((m) => dbNormalized(m.model))))]
  const { rows } = await vehiclePool.query(
    `${ROW_SQL} WHERE v.year = ANY($1::int[]) AND LOWER(v.make) = LOWER($2) AND v.normalized_model = ANY($3::text[]) ORDER BY v.id`,
    [years, make, models]
  )
  for (const g of groups) {
    const slugs = new Set(g.members.map((m) => vehicleSlug(m)))
    out.set(
      g.hubSlug,
      rows.map(toRow).filter((r) => r.year === g.year && slugs.has(r.slug))
    )
  }
  return out
}

const KIND_SQL = {
  ev: `(e.atv_type = 'EV' OR v.fueltype1 = 'Electricity')`,
  gasBased: `(COALESCE(e.atv_type, '') NOT IN ('EV', 'FCV', 'eFCV') AND COALESCE(e.atv_type, '') NOT LIKE 'Plug-in%'
    AND v.fueltype1 NOT IN ('Electricity', 'Hydrogen') AND COALESCE(v.fueltype2, '') <> 'Electricity')`,
}

async function loadClassStats(group: FamilyGroup, rows: HubRow[], index: VehicleIndex): Promise<ClassStats | null> {
  const head = headlineRows(rows)
  if (!head.length) return null
  const ev = head[0].kind === 'ev'
  if (head[0].kind === 'phev' || head[0].kind === 'fcv') return null
  // Most common class among the headline rows
  const counts = new Map<string, number>()
  for (const r of head) counts.set(classBase(r.VClass), (counts.get(classBase(r.VClass)) ?? 0) + 1)
  const vclass = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0]
  const kindSql = ev ? KIND_SQL.ev : KIND_SQL.gasBased
  const where = `v.year = $1 AND regexp_replace(v.vclass, '\\s*-?\\s*(2WD|4WD|AWD)$', '') = $2 AND ${kindSql}`
  const [avgRes, modelsRes] = await Promise.all([
    vehiclePool.query(
      `SELECT AVG(v.comb08)::float AS avg, AVG(NULLIF(e.range_mi, 0))::float AS "avgRange"
       FROM vehicles v LEFT JOIN vehicle_data.vehicle_extra e ON e.vehicle_id = v.id WHERE ${where}`,
      [group.year, vclass]
    ),
    vehiclePool.query(
      `SELECT v.make, v.model, MAX(v.comb08)::float AS best, MAX(NULLIF(e.range_mi, 0))::float AS range
       FROM vehicles v LEFT JOIN vehicle_data.vehicle_extra e ON e.vehicle_id = v.id WHERE ${where}
       GROUP BY v.make, v.model`,
      [group.year, vclass]
    ),
  ])
  // Roll model names up into hubs
  const byHub = new Map<string, { group: FamilyGroup; best: number; range: number | null }>()
  for (const r of modelsRes.rows) {
    const g = index.bySlug.get(vehicleSlug({ year: group.year, make: r.make, model: r.model }))
    if (!g) continue
    const cur = byHub.get(g.hubSlug)
    const range = num(r.range)
    if (!cur) byHub.set(g.hubSlug, { group: g, best: Number(r.best), range })
    else {
      cur.best = Math.max(cur.best, Number(r.best))
      if (range !== null) cur.range = Math.max(cur.range ?? 0, range)
    }
  }
  // EVs are ranked by range (what EV shoppers compare first), everything else by combined MPG
  const score = (x: { best: number; range: number | null }) => (ev ? x.range ?? 0 : x.best)
  const ranked = [...byHub.values()].sort((a, b) => score(b) - score(a) || a.group.make.localeCompare(b.group.make))
  const pos = ranked.findIndex((x) => x.group.hubSlug === group.hubSlug)
  return {
    vclass,
    label: classLabel(vclass),
    avg: num(avgRes.rows[0]?.avg),
    avgRange: num(avgRes.rows[0]?.avgRange),
    models: ranked.length,
    rank: pos >= 0 ? pos + 1 : null,
    ranked: ranked.length,
    top: ranked.filter((x) => x.group.indexable).slice(0, 8),
  }
}

const HUB_TTL_MS = 60 * 60 * 1000
const HUB_CACHE_MAX = 400
const hubCache = new Map<string, { at: number; promise: Promise<HubData | null> }>()

async function buildHub(group: FamilyGroup, index: VehicleIndex): Promise<HubData | null> {
  const years = familyYears(index, group)
  const prevGroup = years.find((y) => y.year === group.year - 1) ?? null
  const next = years.find((y) => y.year === group.year + 1) ?? null
  const rowsByHub = await loadRows(prevGroup ? [group, prevGroup] : [group])
  const rows = rowsByHub.get(group.hubSlug) ?? []
  if (!rows.length) return null
  const prevRows = prevGroup ? rowsByHub.get(prevGroup.hubSlug) ?? [] : []
  let cls: ClassStats | null = null
  try {
    cls = await loadClassStats(group, rows, index)
  } catch (e) {
    console.error('Hub class stats failed:', group.hubSlug, e instanceof Error ? e.message : e)
  }
  return {
    group,
    fullName: `${group.year} ${group.make} ${group.familyName}`,
    rows,
    prev: prevGroup && prevRows.length ? { group: prevGroup, rows: prevRows } : null,
    next,
    years,
    cls,
    prices: getHubPrices(),
  }
}

/** Hub data, memoized for an hour per process. Throws on DB errors (caller should not 404 on those). */
export function getHubData(group: FamilyGroup, index: VehicleIndex): Promise<HubData | null> {
  const now = Date.now()
  const hit = hubCache.get(group.hubSlug)
  if (hit && now - hit.at < HUB_TTL_MS) return hit.promise
  if (hit) hubCache.delete(group.hubSlug)
  const promise = buildHub(group, index)
  hubCache.set(group.hubSlug, { at: now, promise })
  promise.catch(() => hubCache.delete(group.hubSlug))
  // ~20 KB per hub: keep at most HUB_CACHE_MAX (Map keeps insertion order, so the first keys are the oldest)
  while (hubCache.size > HUB_CACHE_MAX) hubCache.delete(hubCache.keys().next().value as string)
  return promise
}

// ---------------------------------------------------------------------------
// Facts and generated copy
// ---------------------------------------------------------------------------

export interface HubFacts {
  ev: boolean
  unit: 'MPG' | 'MPGe'
  head: HubRow[]
  best: HubRow
  worst: HubRow
  kinds: Kind[]
  hybrids: HubRow[]
  gasOnly: HubRow[]
  phevs: HubRow[]
  evs: HubRow[]
  premium: HubRow[]
  rangeBest: HubRow | null
  rangeWorst: HubRow | null
  bestCost: number | null
  prevBest: HubRow | null
  prevKinds: Kind[]
}

const byComb = (a: HubRow, b: HubRow) => comb(b) - comb(a) || (num(b.rangeMi) ?? 0) - (num(a.rangeMi) ?? 0)

export function hubFacts(d: HubData): HubFacts {
  const head = [...headlineRows(d.rows)].sort(byComb)
  const ev = head[0].kind === 'ev'
  const evs = d.rows.filter((r) => r.kind === 'ev')
  const withRange = evs.filter((r) => num(r.rangeMi))
  const sortedRange = [...withRange].sort((a, b) => (num(b.rangeMi) ?? 0) - (num(a.rangeMi) ?? 0))
  const prevHead = d.prev ? [...headlineRows(d.prev.rows)].sort(byComb) : []
  // Only compare like with like (an EV year vs a gas year is not a comparison)
  const prevBest = prevHead.length && (prevHead[0].kind === 'ev') === ev ? prevHead[0] : null
  const best = head[0]
  return {
    ev,
    unit: unitOf(best.kind) as 'MPG' | 'MPGe',
    head,
    best,
    worst: head[head.length - 1],
    kinds: [...new Set(d.rows.map((r) => r.kind))],
    hybrids: d.rows.filter((r) => r.kind === 'hybrid').sort(byComb),
    gasOnly: d.rows.filter((r) => r.kind === 'gas').sort(byComb),
    phevs: d.rows.filter((r) => r.kind === 'phev').sort((a, b) => (phevElectricRange(b) ?? 0) - (phevElectricRange(a) ?? 0)),
    evs,
    premium: d.rows.filter((r) => /Premium/.test(r.fuelType1)),
    rangeBest: sortedRange[0] ?? null,
    rangeWorst: sortedRange[sortedRange.length - 1] ?? null,
    bestCost: liveAnnualCost(best, d.prices),
    prevBest,
    prevKinds: d.prev ? [...new Set(d.prev.rows.map((r) => r.kind))] : [],
  }
}

/**
 * Readable version name: the EPA model name ("RAV4 AWD XLE"), or the family
 * plus drivetrain for the bare model row ("RAV4 FWD"). When EPA rates the same
 * model name with several engines, the displacement is added to tell them apart.
 */
export function versionName(d: Pick<HubData, 'group' | 'rows'>, r: HubRow): string {
  const m = r.model.trim().replace(/\s+/g, ' ')
  const base = normalizeForUrl(m) === d.group.family ? `${m} ${driveShort(r.drive)}` : m
  const dupes = d.rows.filter((x) => x.model.trim() === r.model.trim()).length > 1
  if (!dupes) return base
  const tag = (x: HubRow) => {
    const displ = num(x.displ)
    return [displ && x.kind !== 'ev' ? `${displ.toFixed(1)}L` : '', x.kind === 'hybrid' && !/hybrid|hev/i.test(base) ? 'hybrid' : '', x.kind === 'diesel' ? 'diesel' : '']
      .filter(Boolean)
      .join(' ')
  }
  const extra = tag(r)
  // Same engine too: the transmission is what differs
  const sameTag = d.rows.filter((x) => x.model.trim() === r.model.trim() && tag(x) === extra).length > 1
  const label = extra ? `${base} ${extra}` : base
  return sameTag ? `${label}, ${transLabel(r.trany)}` : label
}

/** "2.5L 4-cyl hybrid, AWD" (drivetrain left out when the version name already says it). */
export function describe(d: Pick<HubData, 'group' | 'rows'>, r: HubRow): string {
  const name = versionName(d, r)
  const drive = driveShort(r.drive)
  return name.includes(drive) ? engineLabel(r) : `${engineLabel(r)}, ${drive}`
}

/** "41 to 44" (or "44" when every row matches) for rows sorted best first. */
const rangeText = (rows: HubRow[]) => {
  const hi = comb(rows[0])
  const lo = comb(rows[rows.length - 1])
  return hi === lo ? fmt(hi) : `${fmt(lo)} to ${fmt(hi)}`
}

/** "a 5 MPG spread" / "an 8 MPG spread" */
const aAn = (x: number) => {
  const t = String(Math.round(x))
  return t.startsWith('8') || t === '11' || t === '18' ? 'an' : 'a'
}

const pct = (a: number, b: number) => Math.round(((a - b) / b) * 100)

function mixPhrase(d: HubData, f: HubFacts): string {
  const k = f.kinds
  const name = d.fullName
  if (k.length === 1) {
    if (k[0] === 'hybrid') return `Every ${name} is a hybrid`
    if (k[0] === 'ev') return `The ${name} is fully electric`
    if (k[0] === 'phev') return `The ${name} is a plug-in hybrid`
    if (k[0] === 'diesel') return `Every ${name} runs on diesel`
    if (k[0] === 'fcv') return `The ${name} runs on hydrogen`
    return `Every ${name} is gas powered, with no hybrid version`
  }
  const names = k.map((x) => KIND_LABEL[x].toLowerCase())
  const list = names.length === 2 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `The ${name} comes in ${list} versions`
}

export interface HubCopy {
  title: string
  description: string
  h1: string
  subtitle: string
  summary: string[]
  verdict: string
  hybridSection: string[] | null
  evSection: string[] | null
  phevSection: string[] | null
  compareSection: string[]
  costIntro: string
  faq: { q: string; a: string }[]
}

export function hubCopy(d: HubData, f: HubFacts): HubCopy {
  const { group, fullName, prices, cls } = d
  const name = fullName
  const short = `${group.make} ${group.familyName}`
  const n = d.rows.length
  const b = f.best
  const w = f.worst
  const u = f.unit
  const bName = versionName(d, b)
  const wName = versionName(d, w)
  const gasWeek = prettyDate(prices.regularWeekOf)
  const year = group.year

  // ---- headline + meta
  let title: string
  let description: string
  let h1: string
  let subtitle: string
  if (f.ev) {
    const rb = f.rangeBest ? num(f.rangeBest.rangeMi) : null
    const rw = f.rangeWorst ? num(f.rangeWorst.rangeMi) : null
    title = `${name} Range, MPGe and Charging Cost`
    h1 = `${name} Range and MPGe`
    subtitle = 'EPA range, efficiency and charging cost for every version'
    description = rb
      ? `The ${name} has an EPA range of ${rw !== rb ? `${rw} to ${rb}` : rb} miles across ${plural(n, 'version')} and is rated up to ${fmt(comb(b))} MPGe. See charging time, yearly charging cost at today's electricity prices and every trim.`
      : `The ${name} is rated up to ${fmt(comb(b))} MPGe across ${plural(n, 'version')}. See charging cost at today's electricity prices and every trim.`
  } else {
    title = `${name} MPG, Gas Mileage and Fuel Cost`
    h1 = `${name} MPG and Gas Mileage`
    subtitle = 'EPA fuel economy, yearly fuel cost and every version compared'
    const range = n > 1 && comb(w) !== comb(b) ? ` across ${plural(n, 'EPA-rated version')} (${fmt(comb(w))} to ${fmt(comb(b))} MPG)` : ''
    description = `The ${name} gets up to ${fmt(comb(b))} MPG combined (${fmt(num(b.city08) ?? 0)} city, ${fmt(num(b.highway08) ?? 0)} highway)${range}. Compare every trim, fuel cost at this week's gas prices${d.prev ? ` and the ${d.prev.group.year} model` : ''}.`
    if (f.kinds.length === 1 && f.kinds[0] === 'phev') {
      title = `${name} MPG, Electric Range and Fuel Cost`
      h1 = `${name} MPG and Electric Range`
    }
  }

  // ---- summary paragraphs
  const summary: string[] = []
  const mix = mixPhrase(d, f)
  if (f.ev) {
    const rb = f.rangeBest ? num(f.rangeBest.rangeMi) : null
    const rw = f.rangeWorst ? num(f.rangeWorst.rangeMi) : null
    let s = `${mix}, and the EPA has rated ${plural(n, 'version')} of it.`
    if (rb && rw && f.rangeBest && f.rangeWorst && rb !== rw)
      s += ` Range runs from ${rw} miles (${versionName(d, f.rangeWorst)}) to ${rb} miles (${versionName(d, f.rangeBest)}) on a full charge.`
    else if (rb) s += ` It is rated for ${rb} miles on a full charge.`
    summary.push(s)
    const kwh = num(b.combE)
    let s2 = n > 1 && comb(w) !== comb(b)
      ? `Efficiency ranges from ${fmt(comb(w))} MPGe (${wName}) to ${fmt(comb(b))} MPGe (${bName}).`
      : `It is rated at ${fmt(comb(b))} MPGe combined (${fmt(num(b.city08) ?? 0)} city, ${fmt(num(b.highway08) ?? 0)} highway).`
    if (kwh && f.bestCost)
      s2 += ` The most efficient version uses ${fmt(kwh)} kWh per 100 miles, so ${MILES_PER_YEAR.toLocaleString('en-US')} miles a year costs about ${usd(f.bestCost)} (${usd(f.bestCost / 12)} a month) at the U.S. average home electricity price of ${prices.elecCents.toFixed(1)} cents per kWh${prices.elecPeriod ? ` (${prices.elecPeriod})` : ''}.`
    summary.push(s2)
  } else {
    let s = n === 1
      ? `The EPA rates one version of the ${name}, at ${fmt(comb(b))} MPG combined (${fmt(num(b.city08) ?? 0)} city, ${fmt(num(b.highway08) ?? 0)} highway). ${mix}.`
      : `${mix}, with ${plural(n, 'EPA-rated version')}. The most efficient is the ${bName} at ${fmt(comb(b))} MPG combined (${fmt(num(b.city08) ?? 0)} city, ${fmt(num(b.highway08) ?? 0)} highway).`
    if (n > 1 && comb(w) !== comb(b)) s += ` The thirstiest is the ${wName} at ${fmt(comb(w))} MPG, ${aAn(Math.abs(comb(b) - comb(w)))} ${fmt(Math.abs(comb(b) - comb(w)))} MPG spread.`
    else if (n > 1) s += ` Every version is rated the same ${fmt(comb(b))} MPG combined.`
    summary.push(s)
    if (f.bestCost) {
      summary.push(
        `At this week's U.S. average of ${usd2(b.kind === 'diesel' && prices.diesel ? prices.diesel : prices.regular)} a gallon for ${b.kind === 'diesel' ? 'diesel' : 'regular'} (EIA, week of ${gasWeek}), driving the ${bName} ${MILES_PER_YEAR.toLocaleString('en-US')} miles a year costs about ${usd(f.bestCost)}, or ${(f.bestCost / MILES_PER_YEAR * 100).toFixed(1)} cents a mile.`
      )
    } else if (num(b.fuelCost08)) {
      summary.push(`The EPA puts the yearly fuel cost of the ${bName} at ${usd(num(b.fuelCost08)!)} for ${MILES_PER_YEAR.toLocaleString('en-US')} miles${/Premium/.test(b.fuelType1) ? ', using the premium gas it requires' : ''}.`)
    }
    if (f.premium.length && f.premium.length < n) summary.push(`${plural(f.premium.length, 'version')} ${f.premium.length === 1 ? 'needs' : 'need'} premium gas, which adds to the running cost.`)
    else if (f.premium.length === n) summary.push(`Every version needs premium gas, so the real cost per mile is higher than the MPG alone suggests.`)
  }

  // ---- class + previous year comparison
  const compareSection: string[] = []
  if (cls && cls.rank) {
    if (f.ev && cls.avgRange && f.rangeBest && num(f.rangeBest.rangeMi)) {
      const rb = num(f.rangeBest.rangeMi)!
      const diff = Math.round(rb - cls.avgRange)
      compareSection.push(
        `Among ${year} electric ${cls.label}, the average EPA range is ${Math.round(cls.avgRange)} miles and the average efficiency is ${cls.avg ? fmt(Math.round(cls.avg)) : 'n/a'} MPGe. The ${short}'s longest-range version goes ${Math.abs(diff)} miles ${diff >= 0 ? 'farther' : 'less far'} than that average, which ranks it #${cls.rank} of ${cls.ranked} electric ${cls.label} by range.`
      )
    } else if (!f.ev && cls.avg) {
      const diff = pct(comb(b), cls.avg)
      compareSection.push(
        `The average ${year} ${cls.label.replace(/s$/, '')} rates ${fmt(Math.round(cls.avg * 10) / 10)} MPG combined (gas and hybrid versions, plug-ins excluded). The best ${short} is ${Math.abs(diff)}% ${diff >= 0 ? 'better' : 'worse'} than that, which ranks it #${cls.rank} of ${cls.ranked} ${cls.label} for ${year}.`
      )
    }
  }
  if (d.prev) {
    const py = d.prev.group.year
    if (f.prevBest) {
      const delta = comb(b) - comb(f.prevBest)
      const pName = versionName(d.prev, f.prevBest)
      let s = delta === 0
        ? `The best ${year} rating matches the ${py} model's ${fmt(comb(f.prevBest))} ${u} (${pName}).`
        : `The best ${year} rating is ${fmt(Math.abs(delta))} ${u} ${delta > 0 ? 'higher' : 'lower'} than the ${py} model's ${fmt(comb(f.prevBest))} ${u} (${pName}).`
      if (f.ev && f.rangeBest) {
        const prevEv = d.prev.rows.filter((r) => r.kind === 'ev' && num(r.rangeMi)).sort((a, c) => (num(c.rangeMi) ?? 0) - (num(a.rangeMi) ?? 0))[0]
        if (prevEv) {
          const dr = (num(f.rangeBest.rangeMi) ?? 0) - (num(prevEv.rangeMi) ?? 0)
          s += dr === 0 ? ` Maximum range is unchanged at ${num(prevEv.rangeMi)} miles.` : ` Maximum range went from ${num(prevEv.rangeMi)} to ${num(f.rangeBest.rangeMi)} miles.`
        }
      }
      compareSection.push(s)
    }
    const added = f.kinds.filter((k) => !f.prevKinds.includes(k))
    const dropped = f.prevKinds.filter((k) => !f.kinds.includes(k))
    if (added.length || dropped.length) {
      const parts: string[] = []
      if (added.length) parts.push(`adds ${added.map((k) => KIND_LABEL[k].toLowerCase()).join(' and ')} versions`)
      if (dropped.length) parts.push(`drops the ${dropped.map((k) => KIND_LABEL[k].toLowerCase()).join(' and ')} versions sold in ${py}`)
      const soFar = year >= new Date().getFullYear() ? ', based on the versions the EPA has rated so far' : ''
      compareSection.push(`For ${year}, the ${group.familyName} ${parts.join(' and ')}${soFar}.`)
    }
    const dn = n - d.prev.rows.length
    if (dn !== 0) compareSection.push(`The EPA has rated ${plural(n, 'version')} for ${year}, ${Math.abs(dn)} ${dn > 0 ? 'more' : 'fewer'} than the ${d.prev.rows.length} it rated for ${py}${year >= new Date().getFullYear() ? ' (more may be added as the model year goes on)' : ''}.`)
  }

  // ---- hybrid section (mixed gas + hybrid lineups get their own section)
  let hybridSection: string[] | null = null
  if (f.hybrids.length) {
    const hb = f.hybrids[0]
    const lines: string[] = []
    if (f.gasOnly.length) {
      const gb = f.gasOnly[0]
      const gain = comb(hb) - comb(gb)
      lines.push(
        `The best ${short} Hybrid (${versionName(d, hb)}) is rated ${fmt(comb(hb))} MPG combined, against ${fmt(comb(gb))} MPG for the best gas-only version (${versionName(d, gb)}). That is ${fmt(Math.abs(gain))} MPG ${gain >= 0 ? 'better' : 'worse'}${gain > 0 ? `, or ${pct(comb(hb), comb(gb))}% more miles per gallon` : ''}.`
      )
      const hc = liveAnnualCost(hb, d.prices)
      const gc = liveAnnualCost(gb, d.prices)
      if (hc && gc && gc > hc) {
        lines.push(
          `At this week's gas price that saves about ${usd(gc - hc)} a year over ${MILES_PER_YEAR.toLocaleString('en-US')} miles (${usd(hc)} versus ${usd(gc)}), or ${usd((gc - hc) * 5)} over five years. Run your own numbers in the fuel savings calculator below.`
        )
      }
      const cityGain = (num(hb.city08) ?? 0) - (num(gb.city08) ?? 0)
      if (cityGain > 0) lines.push(`The gap is widest in town: ${fmt(num(hb.city08) ?? 0)} MPG city for the hybrid versus ${fmt(num(gb.city08) ?? 0)} MPG for the gas version, because the hybrid system recovers energy when braking.`)
    } else {
      lines.push(
        f.hybrids.length === 1
          ? `Every ${name} is a hybrid, rated ${fmt(comb(hb))} MPG combined.`
          : `Every ${name} is a hybrid. The ${f.hybrids.length} hybrid versions are rated ${rangeText(f.hybrids)} MPG combined, with the ${versionName(d, hb)} on top.`
      )
      const awd = f.hybrids.filter((r) => /All-Wheel|4-Wheel/.test(r.drive))
      const fwd = f.hybrids.filter((r) => !/All-Wheel|4-Wheel/.test(r.drive))
      if (awd.length && fwd.length) {
        const diff = comb(fwd.sort(byComb)[0]) - comb(awd.sort(byComb)[0])
        lines.push(diff > 0 ? `All-wheel drive costs ${fmt(diff)} MPG combined compared with the best two-wheel-drive hybrid.` : `All-wheel drive versions match the two-wheel-drive hybrids on combined MPG.`)
      }
    }
    hybridSection = lines
  }

  // ---- EV section (range + charging)
  let evSection: string[] | null = null
  if (f.evs.length) {
    const lines: string[] = []
    const c240 = f.evs.map((r) => num(r.charge240)).filter((x): x is number => !!x)
    if (c240.length) {
      const lo = Math.min(...c240)
      const hi = Math.max(...c240)
      lines.push(`On a 240-volt Level 2 charger, the EPA estimates ${lo === hi ? `${fmt(lo)} hours` : `${fmt(lo)} to ${fmt(hi)} hours`} to charge from empty to full. Most owners plug in overnight and rarely start from empty, so a typical top-up is much shorter.`)
    }
    const kwhs = f.evs.map((r) => num(r.combE)).filter((x): x is number => !!x)
    if (kwhs.length) {
      const lo = Math.min(...kwhs)
      const perMile = (lo * prices.elecCents) / 100 / 100
      lines.push(`At ${fmt(lo)} kWh per 100 miles, home charging works out to about ${(perMile * 100).toFixed(1)} cents a mile at the national average rate, or ${usd2(perMile * 100)} per 100 miles. Rates vary a lot by state, and DC fast charging usually costs two to three times more than charging at home.`)
    }
    if (f.ev && f.rangeBest && num(f.rangeBest.rangeMi)) {
      const r = num(f.rangeBest.rangeMi)!
      lines.push(`EPA range is a combined city and highway figure. Expect less at sustained highway speeds and in cold weather, when cabin heating and a cold battery can cut range by 20% or more. Plan longer drives with about ${Math.round(r * 0.8)} miles between charges for the ${versionName(d, f.rangeBest)}.`)
    }
    evSection = lines.length ? lines : null
  }

  // ---- plug-in hybrid section
  let phevSection: string[] | null = null
  if (f.phevs.length) {
    const p = f.phevs[0]
    const er = phevElectricRange(p)
    const lines: string[] = []
    lines.push(
      `The ${short} plug-in hybrid (${versionName(d, p)}) ${er ? `goes about ${er} miles on electricity before the gas engine takes over, ` : ''}then returns ${fmt(comb(p))} MPG on gas${num(p.combA08) ? `. On battery power it is rated ${fmt(num(p.combA08)!)} MPGe` : ''}.`
    )
    if (er) lines.push(`If most of your daily driving fits inside ${er} miles and you charge at home, you will rarely buy gas. On long trips it behaves like a regular hybrid.`)
    phevSection = lines
  }

  // ---- verdict (one short paragraph)
  let verdict: string
  if (f.ev) {
    const rb = f.rangeBest ? num(f.rangeBest.rangeMi) : null
    const avgR = cls?.avgRange ?? null
    if (rb && avgR) {
      const rel = rb >= avgR * 1.1 ? 'more range than most' : rb <= avgR * 0.9 ? 'less range than most' : 'about average range for'
      verdict = `With up to ${rb} miles of EPA range, the ${short} has ${rel} ${year} electric ${cls!.label}.`
      if (f.rangeBest && f.evs.length > 1) verdict += ` Choose the ${versionName(d, f.rangeBest)} if range matters most.`
      if (f.bestCost) verdict += ` Budget about ${usd(f.bestCost / 12)} a month for home charging at average rates.`
    } else {
      verdict = `The ${short} is rated up to ${fmt(comb(b))} MPGe${rb ? ` and ${rb} miles of range` : ''}.${f.bestCost ? ` Home charging costs about ${usd(f.bestCost / 12)} a month at average U.S. rates.` : ''}`
    }
  } else {
    const avg = cls?.avg ?? null
    const tone = avg ? (comb(b) >= avg * 1.1 ? 'better on gas than most' : comb(b) <= avg * 0.9 ? 'thirstier than most' : 'about average on gas for') : null
    verdict = tone
      ? `The ${short} is ${tone} ${year} ${cls!.label}.${n > 1 ? ` If fuel economy is the priority, the ${bName} is the one to get at ${fmt(comb(b))} MPG.` : ''}`
      : `The ${short} is rated up to ${fmt(comb(b))} MPG combined.${n > 1 ? ` The ${bName} is the most efficient version.` : ''}`
    if (f.hybrids.length && f.gasOnly.length) {
      const hc = liveAnnualCost(f.hybrids[0], prices)
      const gc = liveAnnualCost(f.gasOnly[0], prices)
      if (hc && gc && gc > hc) verdict += ` The hybrid saves roughly ${usd(gc - hc)} a year in gas over the best gas-only version.`
    }
  }

  // ---- FAQ (visible on the page and in FAQPage JSON-LD, same text)
  const faq: { q: string; a: string }[] = []
  if (f.ev) {
    if (f.rangeBest && num(f.rangeBest.rangeMi)) {
      const rb = num(f.rangeBest.rangeMi)!
      const rw = f.rangeWorst ? num(f.rangeWorst.rangeMi) : null
      faq.push({
        q: `How far can the ${name} go on a charge?`,
        a: rw && rw !== rb
          ? `The EPA rates the ${name} at ${rw} to ${rb} miles on a full charge, depending on the version. The ${versionName(d, f.rangeBest)} goes the farthest at ${rb} miles.`
          : `The EPA rates the ${name} at ${rb} miles on a full charge.`,
      })
    }
    faq.push({
      q: `What is the ${name}'s MPGe?`,
      a: `The ${name} is rated ${n > 1 && comb(w) !== comb(b) ? `${fmt(comb(w))} to ${fmt(comb(b))}` : fmt(comb(b))} MPGe combined. The most efficient version, the ${bName}, is rated ${fmt(num(b.city08) ?? 0)} MPGe city and ${fmt(num(b.highway08) ?? 0)} MPGe highway${num(b.combE) ? ` and uses ${fmt(num(b.combE)!)} kWh per 100 miles` : ''}.`,
    })
    const c240 = f.evs.map((r) => num(r.charge240)).filter((x): x is number => !!x)
    if (c240.length) {
      const lo = Math.min(...c240)
      const hi = Math.max(...c240)
      faq.push({
        q: `How long does the ${name} take to charge?`,
        a: `About ${lo === hi ? fmt(lo) : `${fmt(lo)} to ${fmt(hi)}`} hours from empty to full on a 240-volt Level 2 charger, according to the EPA. A standard 120-volt outlet is much slower and is best for topping up overnight.`,
      })
    }
    if (f.bestCost)
      faq.push({
        q: `How much does it cost to charge a ${name}?`,
        a: `At the U.S. average home electricity price of ${prices.elecCents.toFixed(1)} cents per kWh${prices.elecPeriod ? ` (${prices.elecPeriod})` : ''}, driving the ${bName} ${MILES_PER_YEAR.toLocaleString('en-US')} miles a year costs about ${usd(f.bestCost)}, or ${usd(f.bestCost / 12)} a month. Your cost depends on your local rate and how often you use public fast chargers.`,
      })
  } else {
    faq.push({
      q: `What is the ${name}'s gas mileage?`,
      a: n > 1 && comb(w) !== comb(b)
        ? `The ${name} gets ${fmt(comb(w))} to ${fmt(comb(b))} MPG combined depending on the version. The best is the ${bName} at ${fmt(num(b.city08) ?? 0)} MPG city, ${fmt(num(b.highway08) ?? 0)} MPG highway and ${fmt(comb(b))} MPG combined.`
        : `The ${name} gets ${fmt(comb(b))} MPG combined, ${fmt(num(b.city08) ?? 0)} MPG in the city and ${fmt(num(b.highway08) ?? 0)} MPG on the highway.`,
    })
    if (n > 1)
      faq.push({
        q: `Which ${name} gets the best MPG?`,
        a: `The ${bName} (${describe(d, b)}) is the most efficient at ${fmt(comb(b))} MPG combined.${comb(w) !== comb(b) ? ` The least efficient is the ${wName} at ${fmt(comb(w))} MPG.` : ''}`,
      })
    if (f.hybrids.length && f.gasOnly.length)
      faq.push({
        q: `Is there a ${name} Hybrid?`,
        a: `Yes. The best ${short} Hybrid is rated ${fmt(comb(f.hybrids[0]))} MPG combined, compared with ${fmt(comb(f.gasOnly[0]))} MPG for the best gas-only version.`,
      })
    else if (f.hybrids.length)
      faq.push({ q: `Is the ${name} a hybrid?`, a: `Yes. Every ${name} the EPA has rated is a hybrid, rated ${rangeText(f.hybrids)} MPG combined.` })
    else if (!f.phevs.length && f.kinds.includes('gas'))
      faq.push({ q: `Does the ${name} come as a hybrid?`, a: `No. The EPA has not rated a hybrid version of the ${name}; every version uses a conventional ${f.kinds.includes('diesel') ? 'gas or diesel ' : 'gas '}engine.` })
    if (f.bestCost)
      faq.push({
        q: `How much does it cost to fill up and drive a ${name} for a year?`,
        a: `Driving the ${bName} ${MILES_PER_YEAR.toLocaleString('en-US')} miles a year costs about ${usd(f.bestCost)} at this week's U.S. average ${b.kind === 'diesel' ? 'diesel' : 'regular gas'} price of ${usd2(b.kind === 'diesel' && prices.diesel ? prices.diesel : prices.regular)} a gallon, or about ${usd(f.bestCost / 12)} a month.`,
      })
    if (f.premium.length)
      faq.push({
        q: `Does the ${name} need premium gas?`,
        a: f.premium.length === n
          ? `Yes. Every version of the ${name} is rated on premium gasoline.`
          : `Some versions do. ${plural(f.premium.length, 'version')} of the ${n} ${f.premium.length === 1 ? 'is' : 'are'} rated on premium, including the ${versionName(d, f.premium[0])}; the rest use regular.`,
      })
  }
  if (d.prev && f.prevBest)
    faq.push({
      q: `Is the ${name} more efficient than the ${d.prev.group.year} model?`,
      a: (() => {
        const delta = comb(b) - comb(f.prevBest!)
        return delta === 0
          ? `No change at the top. The best ${year} version and the best ${d.prev.group.year} version are both rated ${fmt(comb(b))} ${u} combined.`
          : `${delta > 0 ? 'Yes' : 'No'}. The best ${year} version is rated ${fmt(comb(b))} ${u} combined, compared with ${fmt(comb(f.prevBest!))} ${u} for the best ${d.prev.group.year} version.`
      })(),
    })

  const costIntro = f.ev
    ? `Charging cost at the U.S. average home electricity price of ${prices.elecCents.toFixed(1)} cents per kWh${prices.elecPeriod ? ` (${prices.elecPeriod})` : ''}.`
    : `Fuel cost at this week's U.S. average prices (EIA, week of ${gasWeek}): ${usd2(prices.regular)} a gallon for regular${prices.diesel ? ` and ${usd2(prices.diesel)} for diesel` : ''}. Versions that need premium or run on other fuels show the EPA estimate instead.`

  return { title, description, h1, subtitle, summary, verdict, hybridSection, evSection, phevSection, compareSection, costIntro, faq }
}
