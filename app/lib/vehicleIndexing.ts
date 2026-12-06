/**
 * Which /vehicles/[slug] pages Google should index, and the model-year hubs.
 *
 * Every (year, make, model) row in the EPA data gets its own URL, so one car
 * (e.g. the 2025 Rivian R1T) is split across 20+ near-identical trim pages.
 * Google treats that as scaled thin content and ignores the whole section
 * (~875 vehicle pages were de-indexed in 2026). We keep every URL working
 * (200) but only ask search engines to index one strong page per model year:
 *
 *  1. Rows are grouped by model year + make + "model family" (modelFamilyName()).
 *  2. Each group has a MODEL-YEAR HUB at /vehicles/{year}-{make}-{family}-mpg
 *     (e.g. /vehicles/2026-toyota-camry-mpg). The hub lists every version with
 *     its MPG, range and cost, compares it to the previous model year and its
 *     class, and answers the common questions. If a row already exists with
 *     the hub's exact slug (a bare model name such as "Accord"), that URL is
 *     the hub and the row is shown as one of its versions.
 *  3. A hub is indexable when its model year >= KEEPER_MIN_YEAR and the make
 *     is not a low-volume exotic (NON_KEEPER_MAKES).
 *  4. Pages in VEHICLE_INDEX_ALLOWLIST (already earn Google/Bing impressions)
 *     are always indexable with a self canonical, even trims of a hub.
 *  5. Everything else is noindex,follow. Trims of an indexable hub point their
 *     canonical at the hub; out-of-scope pages keep a self canonical
 *     (pointing a canonical at another noindexed page sends mixed signals).
 *
 * Family rules (modelFamilyName):
 *  - Start from the first word of the model, or the first two/three for
 *    compound names ("Grand Cherokee", "Model Y", "Range Rover Sport", "GR Corolla").
 *  - EPA's baseModel refines that when it names a separate nameplate the
 *    first word would swallow ("Bronco Sport", "Corolla Cross", "Mustang Mach-E",
 *    "Ioniq 5", "Q4 e-tron", "Prius Prime", "RAV4 Prime"). Only whitelisted
 *    suffixes (BASE_REFINEMENT) are accepted, so trim/body words such as
 *    "Gladiator Pickup" or "TT Roadster" don't split a model.
 *  - Electric versions sold as their own product get their own family when the
 *    row is an EV and the name carries an EV token: "Equinox EV", "Blazer EV",
 *    "Silverado EV", "Kona Electric", "Macan Electric", "F150 Lightning".
 *  - Hybrids and plug-in hybrids stay on their base model's hub (the RAV4 hub
 *    has a hybrid section with its own #hybrid anchor). Exception: Toyota's
 *    "Prime" plug-ins, which EPA and Toyota name as separate models and people
 *    search separately ("rav4 prime mpg").
 *
 * Slug collisions: a hub slug can equal the slug of a row that would otherwise
 * belong to a different family. The hub always wins: such rows are moved into
 * the hub's group, because that URL can only render one page (buildVehicleIndex).
 *
 * Pure functions here are shared by the vehicle page, the sitemap and the
 * /vehicles directory so all three always agree.
 */
import { VEHICLE_INDEX_ALLOWLIST } from './vehicleIndexAllowlist'

/** Oldest model year whose hub pages are indexed. Bump yearly if desired. */
export const KEEPER_MIN_YEAR = 2018

/**
 * Supercar / coachbuilder / defunct-startup makes: near-zero "MPG" search
 * demand, so their hubs are never indexed (they still render, and any page
 * that earned impressions is covered by the allowlist).
 */
export const NON_KEEPER_MAKES: ReadonlySet<string> = new Set([
  'aston martin',
  'bentley',
  'bmw alpina',
  'bugatti',
  'bugatti rimac',
  'ferrari',
  'kandi',
  'koenigsegg',
  'lamborghini',
  'lordstown',
  'maybach',
  'mclaren automotive',
  'mobility ventures llc',
  'pagani',
  'rolls-royce',
  'roush performance',
  'ruf automobile',
  'saleen',
  'shelby',
  'spyker',
  'sti',
])

/**
 * First words that are not a model on their own ("Grand Cherokee",
 * "Model 3", "Range Rover", "GR Supra", "AMG C43", "Electrified G80" ...).
 * When a model name starts with one of these, the family is the first two words.
 */
const COMPOUND_PREFIXES = new Set([
  'amg', 'el', 'electrified', 'fj', 'gr', 'grand', 'land', 'model', 'monte', 'new',
  'park', 'pt', 'range', 'rs', 's', 'santa', 'town', 'vf',
])
const RANGE_ROVER_LINES = /^(sport|evoque|velar)$/i

/** Words EPA's baseModel may add to the first-word family to name a separate nameplate. */
const BASE_REFINEMENT = /^(sport|cross|connect|mach-e|lightning|ev|euv|prime|signia|city|express.*|e-tron|e-tron gt|gt|buzz|\d+|spider|c|sportback)$/i

/** Name tokens that mark an electric version sold as its own product. */
const EV_TOKENS: [RegExp, string][] = [
  [/(^|\s)EV(\s|$)/i, 'EV'],
  [/(^|\s)Electric(\s|$)/i, 'Electric'],
  [/(^|\s)e-tron(\s|$)/i, 'e-tron'],
  [/(^|\s)Lightning(\s|$)/i, 'Lightning'],
  [/(^|\s)Folgore(\s|$)/i, 'Folgore'],
  [/(^|\s)Recharge(\s|$)/i, 'Recharge'],
  [/(^|\s)Mach-E(\s|$)/i, 'Mach-E'],
]

/** Same normalization the vehicle page / sitemap use for URLs. */
export function normalizeForUrl(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s/g, '-')
}

export function vehicleSlug(v: { year: number | string; make: string; model: string }): string {
  return `${v.year}-${normalizeForUrl(v.make)}-${normalizeForUrl(v.model)}-mpg`
}

function familyWordCount(words: string[]): number {
  const first = words[0]?.toLowerCase() ?? ''
  if (!COMPOUND_PREFIXES.has(first) || words.length < 2) return 1
  if (first === 'range' && words[2] && RANGE_ROVER_LINES.test(words[2])) return 3
  return 2
}

/**
 * Human-readable family name: "CR-V" for "CR-V AWD", "Grand Cherokee" for
 * "Grand Cherokee 4WD", "Bronco Sport" for "Bronco Sport 4WD" (EPA baseModel),
 * "Equinox EV" for the electric "Equinox EV FWD". See the header comment.
 *
 * @param baseModel EPA baseModel for the row, if known
 * @param ev true when the row is a battery-electric vehicle; undefined = unknown
 */
export function modelFamilyName(model: string, baseModel?: string | null, ev?: boolean): string {
  const clean = model.trim().replace(/\s+/g, ' ')
  const words = clean.split(' ')
  let name = words.slice(0, familyWordCount(words)).join(' ')

  const base = baseModel?.trim().replace(/\s+/g, ' ')
  if (base) {
    const nb = normalizeForUrl(base)
    const nn = normalizeForUrl(name)
    const nm = normalizeForUrl(clean)
    if (nb.length > nn.length && nb.startsWith(nn + '-') && (nm === nb || nm.startsWith(nb + '-'))) {
      const extra = base.split(' ').slice(name.split(' ').length).join(' ')
      if (BASE_REFINEMENT.test(extra)) name = base
    }
  }

  if (ev !== false) {
    const rest = ` ${clean} `
    for (const [re, token] of EV_TOKENS) {
      if (re.test(rest) && !re.test(` ${name} `)) {
        name = `${name} ${token}`
        break
      }
      if (re.test(` ${name} `)) break
    }
  }
  return name
}

/** Normalized family key ("cr-v", "grand-cherokee", "equinox-ev"). */
export function modelFamily(model: string, baseModel?: string | null, ev?: boolean): string {
  return normalizeForUrl(modelFamilyName(model, baseModel, ev))
}

export function hubSlugFor(year: number, make: string, family: string): string {
  return `${year}-${normalizeForUrl(make)}-${family}-mpg`
}

export interface VehicleRef {
  year: number
  make: string
  model: string
  /** EPA baseModel (vehicle_data.vehicle_extra.base_model), most common for this model name */
  baseModel?: string | null
  /** true when this model name is a battery-electric vehicle */
  ev?: boolean
}

export interface FamilyGroup {
  year: number
  make: string
  /** normalized family key */
  family: string
  /** display name, e.g. "RAV4", "Equinox EV" */
  familyName: string
  /** /vehicles/{hubSlug} renders the model-year hub */
  hubSlug: string
  /** a real EPA row has exactly the hub's slug (bare model name) */
  hasBareRow: boolean
  /** every model name in the group: bare row first, then alphabetical */
  members: VehicleRef[]
  /** every member is battery-electric */
  allEv: boolean
  /** hub is indexable by rule (before the allowlist is considered) */
  indexable: boolean
}

export interface VehicleIndex {
  groups: FamilyGroup[]
  /** trim slug -> group the row belongs to */
  bySlug: Map<string, FamilyGroup>
  /** hub slug -> group */
  hubBySlug: Map<string, FamilyGroup>
  /** "make|family" -> groups for every model year, newest first */
  byMakeFamily: Map<string, FamilyGroup[]>
  newestYear: number
}

export function isKeeperEligible(year: number, make: string): boolean {
  return year >= KEEPER_MIN_YEAR && !NON_KEEPER_MAKES.has(make.toLowerCase())
}

/** Most common value; ties go to the one that is not all caps, then alphabetical. */
function pickName(names: string[]): string {
  const counts = new Map<string, number>()
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1)
  const caps = (s: string) => (s === s.toUpperCase() && /[A-Z]{3}/.test(s) ? 1 : 0)
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || caps(a[0]) - caps(b[0]) || a[0].localeCompare(b[0]))[0][0]
}

export function buildVehicleIndex(rows: VehicleRef[]): VehicleIndex {
  interface Bucket { year: number; make: string; makeKey: string; family: string; names: string[]; members: Map<string, VehicleRef> }
  const buckets = new Map<string, Bucket>()
  let newestYear = 0
  for (const r of rows) {
    const year = Number(r.year)
    if (!year || !r.make || !r.model) continue
    if (year > newestYear) newestYear = year
    const name = modelFamilyName(r.model, r.baseModel, r.ev)
    const family = normalizeForUrl(name)
    if (!family) continue
    const makeKey = r.make.toLowerCase()
    const key = `${year}|${makeKey}|${family}`
    let b = buckets.get(key)
    if (!b) buckets.set(key, (b = { year, make: r.make, makeKey, family, names: [], members: new Map() }))
    b.names.push(name)
    const ref: VehicleRef = { year, make: r.make, model: r.model.trim(), baseModel: r.baseModel ?? null, ev: r.ev }
    const slug = vehicleSlug(ref)
    if (!b.members.has(slug)) b.members.set(slug, ref)
  }

  // Slug collisions: a row whose own slug is another group's hub slug moves into that group.
  const hubKey = new Map<string, string>()
  for (const [key, b] of buckets) hubKey.set(hubSlugFor(b.year, b.make, b.family), key)
  for (const [key, b] of buckets) {
    for (const [slug, ref] of [...b.members]) {
      const owner = hubKey.get(slug)
      if (owner && owner !== key) {
        b.members.delete(slug)
        buckets.get(owner)!.members.set(slug, ref)
      }
    }
  }

  const groups: FamilyGroup[] = []
  const bySlug = new Map<string, FamilyGroup>()
  const hubBySlug = new Map<string, FamilyGroup>()
  const byMakeFamily = new Map<string, FamilyGroup[]>()

  for (const b of buckets.values()) {
    if (b.members.size === 0) continue
    const hubSlug = hubSlugFor(b.year, b.make, b.family)
    const members = [...b.members.entries()]
      .sort(([sa, a], [sb, bb]) => (sa === hubSlug ? -1 : sb === hubSlug ? 1 : a.model.localeCompare(bb.model)))
      .map(([, m]) => m)
    const group: FamilyGroup = {
      year: b.year,
      make: b.make,
      family: b.family,
      familyName: pickName(b.names),
      hubSlug,
      hasBareRow: b.members.has(hubSlug),
      members,
      allEv: members.every((m) => m.ev === true),
      indexable: isKeeperEligible(b.year, b.make),
    }
    groups.push(group)
    hubBySlug.set(hubSlug, group)
    for (const slug of b.members.keys()) bySlug.set(slug, group)
    const mfKey = `${b.makeKey}|${b.family}`
    let years = byMakeFamily.get(mfKey)
    if (!years) byMakeFamily.set(mfKey, (years = []))
    years.push(group)
  }
  for (const years of byMakeFamily.values()) years.sort((a, b) => b.year - a.year)
  groups.sort((a, b) => b.year - a.year || a.make.localeCompare(b.make) || a.family.localeCompare(b.family))

  return { groups, bySlug, hubBySlug, byMakeFamily, newestYear }
}

export function isAllowlisted(slug: string): boolean {
  return VEHICLE_INDEX_ALLOWLIST.has(slug.toLowerCase())
}

/** All model years of a group's family, newest first. */
export function familyYears(index: VehicleIndex, group: FamilyGroup): FamilyGroup[] {
  return index.byMakeFamily.get(`${group.make.toLowerCase()}|${group.family}`) ?? [group]
}

export type IndexReason = 'hub' | 'allowlist' | 'trim' | 'out-of-scope' | 'unknown'

export interface IndexDecision {
  indexable: boolean
  /** slug the canonical tag should point at */
  canonicalSlug: string
  reason: IndexReason
  group?: FamilyGroup
  /** the slug is a model-year hub (render the hub page) */
  isHub: boolean
}

/**
 * Index/canonical decision for a page. `slug` must be the page's canonical
 * slug form (vehicleSlug() for rows, hubSlug for hubs). With no index
 * available (DB down) we fall back to: indexable, self canonical.
 */
export function getIndexDecision(slug: string, index: VehicleIndex | null): IndexDecision {
  const s = slug.toLowerCase()
  const hub = index?.hubBySlug.get(s)
  const group = hub ?? index?.bySlug.get(s)
  if (hub) {
    const indexable = hub.indexable || isAllowlisted(s)
    return { indexable, canonicalSlug: s, reason: indexable && !hub.indexable ? 'allowlist' : 'hub', group, isHub: true }
  }
  if (isAllowlisted(s)) return { indexable: true, canonicalSlug: s, reason: 'allowlist', group, isHub: false }
  if (!index) return { indexable: true, canonicalSlug: s, reason: 'unknown', isHub: false }
  if (!group || !group.indexable) return { indexable: false, canonicalSlug: s, reason: 'out-of-scope', group, isHub: false }
  return { indexable: false, canonicalSlug: group.hubSlug, reason: 'trim', group, isHub: false }
}

/** Every slug that should be listed in the sitemap (indexable hubs + allowlist), deduplicated. */
export function getIndexableSlugs(index: VehicleIndex | null): string[] {
  const out = new Set<string>()
  // Index unavailable (DB down): still list the allowlist rather than nothing
  if (index) for (const g of index.groups) if (g.indexable) out.add(g.hubSlug)
  for (const s of VEHICLE_INDEX_ALLOWLIST) out.add(s)
  return [...out]
}

// ---------------------------------------------------------------------------
// Data loading (server only). One row per (year, make, model) name, ~21k rows,
// read straight from Postgres and memoized per process.
// ---------------------------------------------------------------------------

const INDEX_TTL_MS = 6 * 60 * 60 * 1000
let memo: { at: number; promise: Promise<VehicleIndex | null> } | null = null

async function loadVehicleIndex(): Promise<VehicleIndex | null> {
  try {
    const { vehiclePool } = await import('./vehicleDb')
    const { rows } = await vehiclePool.query(`
      SELECT v.year, v.make, v.model,
        mode() WITHIN GROUP (ORDER BY NULLIF(e.base_model, '')) AS "baseModel",
        bool_or(e.atv_type = 'EV' OR v.fueltype1 = 'Electricity') AS ev
      FROM vehicles v
      LEFT JOIN vehicle_data.vehicle_extra e ON e.vehicle_id = v.id
      GROUP BY v.year, v.make, v.model
    `)
    if (rows.length === 0) throw new Error('vehicles table returned no rows')
    return buildVehicleIndex(
      rows.map((r) => ({ year: Number(r.year), make: r.make, model: r.model, baseModel: r.baseModel, ev: r.ev === true }))
    )
  } catch (error) {
    console.error('Vehicle index unavailable:', error instanceof Error ? error.message : error)
    return null
  }
}

export async function getVehicleIndex(): Promise<VehicleIndex | null> {
  const now = Date.now()
  if (memo && now - memo.at < INDEX_TTL_MS) return memo.promise
  const promise = loadVehicleIndex()
  memo = { at: now, promise }
  // Don't keep a failed load around: retry on the next request
  promise.then((idx) => {
    if (!idx && memo?.promise === promise) memo = null
  })
  return promise
}
