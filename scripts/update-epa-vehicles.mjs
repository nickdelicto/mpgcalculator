#!/usr/bin/env node
/**
 * Refreshes public.vehicles from the EPA fuel economy database (fueleconomy.gov)
 * and fills vehicle_data.vehicle_extra with the EPA fields the vehicles table has
 * no columns for (EV range, charge times, annual fuel cost, vehicle type ...).
 *
 *   node scripts/update-epa-vehicles.mjs --dry-run        # full run inside a transaction, then ROLLBACK
 *   node scripts/update-epa-vehicles.mjs                  # apply (backs up public.vehicles first)
 *   node scripts/update-epa-vehicles.mjs --file=/path/vehicles.csv(.zip)
 *
 * Idempotent. Rows are matched on (make, model, year, trany, drive, displ,
 * cylinders, fuelType1, fuelType2); within a key, rows already linked to an EPA
 * id (vehicle_extra.epa_id) are paired first, the rest in file order. Changed
 * values are updated, unmatched EPA rows are inserted. Rows that vanished from
 * the EPA file are KEPT, so no existing /vehicles/... URL ever breaks.
 *
 * Also repairs model names Excel once turned into dates ("3-Sep" was the Saab
 * 9-3). The old URLs 301 to the fixed ones (next.config.js redirects).
 *
 * Backups: vehicle_data.vehicles_backup_YYYYMMDD (latest 3 kept). Restore with
 *   BEGIN; DELETE FROM public.vehicles;
 *   INSERT INTO public.vehicles SELECT * FROM vehicle_data.vehicles_backup_YYYYMMDD;
 *   SELECT setval('public.vehicles_id_seq', (SELECT max(id) FROM public.vehicles)); COMMIT;
 *
 * Cron (monthly, EPA adds new models through the year):
 *   40 11 3 * *  cd /home/delicto/apps/mpgcalculator && /usr/bin/node scripts/update-epa-vehicles.mjs >> logs/epa-vehicles.log 2>&1
 */
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Readable } from 'node:stream'
import { inflateRawSync } from 'node:zlib'
import dotenv from 'dotenv'
import pg from 'pg'
import csv from 'csv-parser'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
for (const f of ['.env.local', '.env']) if (existsSync(join(ROOT, f))) dotenv.config({ path: join(ROOT, f) })

const EPA_ZIP = 'https://www.fueleconomy.gov/feg/epadata/vehicles.csv.zip'
const args = process.argv.slice(2)
const DRY = args.includes('--dry-run')
const FILE = (args.find((a) => a.startsWith('--file=')) || '').slice(7)
const MIN_YEAR = Number((args.find((a) => a.startsWith('--min-year=')) || '').slice(11)) || 2000
const BACKUPS_KEPT = 3

// Model names Excel turned into dates in the original import ("9-3" -> "3-Sep").
const NAME_FIXES = [
  { make: 'Saab', from: '3-Sep', to: '9-3' },
  { make: 'Saab', from: '5-Sep', to: '9-5' },
]
const MANGLED = /(^|\s)(\d{1,2}-(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)-\d{2,4})(\s|$)/i

const log = (...a) => console.log(`[${new Date().toISOString()}]`, ...a)

// ---------- helpers ----------
const normModel = (m) => m.toLowerCase().replace(/[^a-z0-9]/g, ' ').replace(/\s+/g, ' ').trim()
const slugPart = (t) => normModel(t).replace(/\s/g, '-')
const slug = (r) => `${r.year}-${slugPart(r.make)}-${slugPart(r.model)}-mpg`
function num(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const int = (v) => (num(v) === null ? null : Math.round(num(v)))
const str = (v) => (v === null || v === undefined ? '' : String(v).trim())
const strOrNull = (v) => str(v) || null

// public.vehicles value columns, in the same conventions as the original import
// ('' for empty strings, 0 for missing MPG, -1 for missing CO2/GHG, NULL displ/cylinders for EVs).
const COLS = {
  vclass: ['VClass', str], trany: ['trany', str], drive: ['drive', str], displ: ['displ', num], cylinders: ['cylinders', int],
  fueltype1: ['fuelType1', str], fueltype2: ['fuelType2', str],
  city08: ['city08', num], highway08: ['highway08', num], comb08: ['comb08', num],
  citya08: ['cityA08', num], highwaya08: ['highwayA08', num], comba08: ['combA08', num],
  startstop: ['startStop', str], scharger: ['sCharger', str], tcharger: ['tCharger', str],
  phevblended: ['phevBlended', (v) => str(v).toLowerCase() === 'true'],
  phevcity: ['phevCity', num], phevhwy: ['phevHwy', num], phevcomb: ['phevComb', num],
  co2: ['co2', int], co2a: ['co2A', int], ghgscore: ['ghgScore', int], ghgscorea: ['ghgScoreA', int],
}
const EXTRA = {
  epa_id: ['id', int], atv_type: ['atvType', strOrNull], base_model: ['baseModel', strOrNull], ev_motor: ['evMotor', strOrNull],
  eng_dscr: ['eng_dscr', strOrNull], trans_dscr: ['trans_dscr', strOrNull], guzzler: ['guzzler', strOrNull],
  range_mi: ['range', num], range_city: ['rangeCity', num], range_hwy: ['rangeHwy', num],
  range_a: ['rangeA', strOrNull], range_city_a: ['rangeCityA', num], range_hwy_a: ['rangeHwyA', num],
  charge120: ['charge120', num], charge240: ['charge240', num], charge240b: ['charge240b', num],
  c240_dscr: ['c240Dscr', strOrNull], c240b_dscr: ['c240bDscr', strOrNull],
  city_e: ['cityE', num], highway_e: ['highwayE', num], comb_e: ['combE', num],
  fuel_cost08: ['fuelCost08', int], fuel_cost_a08: ['fuelCostA08', int], you_save_spend: ['youSaveSpend', int],
  fe_score: ['feScore', int], barrels08: ['barrels08', num], epa_modified_on: ['modifiedOn', strOrNull],
}
const EXTRA_DDL = `
  CREATE SCHEMA IF NOT EXISTS vehicle_data;
  CREATE TABLE IF NOT EXISTS vehicle_data.vehicle_extra (
    vehicle_id integer PRIMARY KEY,          -- public.vehicles.id
    epa_id integer,                          -- fueleconomy.gov vehicle id
    atv_type text, base_model text, ev_motor text, eng_dscr text, trans_dscr text, guzzler text,
    range_mi numeric, range_city numeric, range_hwy numeric,
    range_a text, range_city_a numeric, range_hwy_a numeric,
    charge120 numeric, charge240 numeric, charge240b numeric, c240_dscr text, c240b_dscr text,
    city_e numeric, highway_e numeric, comb_e numeric,
    fuel_cost08 integer, fuel_cost_a08 integer, you_save_spend integer, fe_score integer, barrels08 numeric,
    epa_modified_on text,
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS vehicle_extra_epa_id_idx ON vehicle_data.vehicle_extra (epa_id);`

const same = (a, b) => {
  if (a === null || a === undefined || a === '') return b === null || b === undefined || b === ''
  if (typeof a === 'boolean' || typeof b === 'boolean') return Boolean(a) === Boolean(b)
  const na = Number(a), nb = Number(b)
  if (a !== '' && b !== '' && b !== null && Number.isFinite(na) && Number.isFinite(nb)) return Math.abs(na - nb) < 1e-6
  return String(a) === String(b)
}
const keyOf = (r) => [r.make, r.model, r.year, r.trany, r.drive, r.displ === null ? '' : Number(r.displ), r.cylinders ?? '', r.fueltype1, r.fueltype2].join('|')

// ---------- EPA file ----------
function unzipFirstCsv(buf) {
  // Minimal ZIP reader (central directory -> local header -> deflate) so no extra dependency is needed.
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  if (eocd < 0) throw new Error('Not a zip file')
  let p = buf.readUInt32LE(eocd + 16)
  const entries = buf.readUInt16LE(eocd + 10)
  for (let n = 0; n < entries; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Bad zip central directory')
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20)
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32)
    const local = buf.readUInt32LE(p + 42)
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen)
    p += 46 + nameLen + extraLen + commentLen
    if (!name.toLowerCase().endsWith('.csv')) continue
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28)
    const data = buf.subarray(start, start + csize)
    if (method === 0) return data
    if (method === 8) return inflateRawSync(data)
    throw new Error(`Unsupported zip compression method ${method}`)
  }
  throw new Error('No .csv inside the zip')
}

async function loadEpaCsv() {
  let buf
  if (FILE) {
    buf = readFileSync(FILE)
    log(`Read ${FILE} (${(buf.length / 1e6).toFixed(1)} MB)`)
  } else {
    const res = await fetch(EPA_ZIP, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; epa-vehicle-updater)' } })
    if (!res.ok) throw new Error(`EPA download failed: HTTP ${res.status}`)
    buf = Buffer.from(await res.arrayBuffer())
    log(`Downloaded ${EPA_ZIP} (${(buf.length / 1e6).toFixed(1)} MB)`)
  }
  if (buf.readUInt32LE(0) === 0x04034b50) buf = unzipFirstCsv(buf)
  const rows = []
  await new Promise((resolve, reject) => {
    Readable.from([buf])
      .pipe(csv({ mapHeaders: ({ header }) => header.replace(/^﻿/, '').trim() }))
      .on('data', (r) => rows.push(r))
      .on('end', resolve)
      .on('error', reject)
  })
  for (const h of ['id', 'make', 'model', 'year', 'comb08', 'fuelType1', 'atvType', 'range', 'charge240', 'fuelCost08', 'youSaveSpend']) {
    if (!(h in (rows[0] || {}))) throw new Error(`EPA file is missing column "${h}" (format changed?)`)
  }
  if (rows.length < 40000) throw new Error(`EPA file has only ${rows.length} rows, refusing to import`)
  return rows
}

// ---------- main ----------
const pool = new pg.Pool({
  user: process.env.DB_USER, host: process.env.DB_HOST, database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD, port: Number(process.env.DB_PORT || 5432),
})

async function main() {
  log(`EPA vehicle update${DRY ? ' (DRY RUN, rolled back at the end)' : ''}, model years >= ${MIN_YEAR}`)
  const raw = await loadEpaCsv()
  const client = await pool.connect()
  const stats = { epaRows: 0, renamed: 0, updated: 0, inserted: 0, unchanged: 0, keptUnmatched: 0, extraUpserted: 0, fieldChanges: {} }
  try {
    await client.query('BEGIN')
    await client.query(EXTRA_DDL)

    // 1. Repair Excel-mangled model names
    const renamedSlugs = []
    for (const fix of NAME_FIXES) {
      const { rows } = await client.query(
        `UPDATE public.vehicles SET model = $3, normalized_model = $4 WHERE make = $1 AND model = $2 RETURNING year`,
        [fix.make, fix.from, fix.to, normModel(fix.to)],
      )
      stats.renamed += rows.length
      for (const y of new Set(rows.map((r) => r.year))) renamedSlugs.push(`${slug({ year: y, make: fix.make, model: fix.from })} -> ${slug({ year: y, make: fix.make, model: fix.to })}`)
    }
    const { rows: suspicious } = await client.query(`SELECT DISTINCT make, model FROM public.vehicles`)
    const stillMangled = suspicious.filter((r) => MANGLED.test(r.model))
    if (stillMangled.length) log('WARNING possible Excel-mangled model names:', stillMangled.map((r) => `${r.make} ${r.model}`).join(', '))

    // 2. Current rows (+ EPA ids from earlier runs)
    const { rows: dbRows } = await client.query(
      `SELECT v.*, e.epa_id FROM public.vehicles v LEFT JOIN vehicle_data.vehicle_extra e ON e.vehicle_id = v.id ORDER BY v.id`,
    )
    const oldSlugs = new Set(dbRows.map(slug))
    // Keep the make spelling already in the DB ("MINI" vs EPA's occasional "Mini") so dropdowns don't list both
    const makeCase = new Map()
    {
      const counts = new Map()
      for (const r of dbRows) counts.set(r.make, (counts.get(r.make) || 0) + 1)
      for (const [m, c] of counts) {
        const k = m.toLowerCase()
        if (!makeCase.has(k) || counts.get(makeCase.get(k)) < c) makeCase.set(k, m)
      }
    }

    // 3. EPA rows in our column conventions
    const epa = []
    for (const r of raw) {
      const year = int(r.year)
      if (!year || year < MIN_YEAR || !str(r.make) || !str(r.model)) continue
      const make = makeCase.get(str(r.make).toLowerCase()) || str(r.make)
      const row = { make, model: str(r.model), year }
      for (const [col, [src, fn]] of Object.entries(COLS)) row[col] = fn(r[src])
      const extra = {}
      for (const [col, [src, fn]] of Object.entries(EXTRA)) extra[col] = fn(r[src])
      epa.push({ row, extra })
    }
    stats.epaRows = epa.length

    const dbByKey = new Map()
    for (const r of dbRows) {
      const k = keyOf(r)
      if (!dbByKey.has(k)) dbByKey.set(k, [])
      dbByKey.get(k).push(r)
    }
    const epaByKey = new Map()
    for (const e of epa) {
      const k = keyOf(e.row)
      if (!epaByKey.has(k)) epaByKey.set(k, [])
      epaByKey.get(k).push(e)
    }

    // 4. Pair, update, insert
    const extras = [] // [vehicle_id, extra]
    const newSlugs = new Set()
    for (const [k, list] of epaByKey) {
      const candidates = [...(dbByKey.get(k) || [])]
      const pairs = []
      const rest = []
      for (const e of list) {
        const i = candidates.findIndex((d) => d.epa_id !== null && d.epa_id === e.extra.epa_id)
        if (i >= 0) pairs.push([candidates.splice(i, 1)[0], e])
        else rest.push(e)
      }
      for (const e of rest) {
        // Prefer rows never linked to an EPA id; fall back to any leftover row with the same key
        let i = candidates.findIndex((d) => d.epa_id === null)
        if (i < 0 && candidates.length) i = 0
        if (i >= 0) pairs.push([candidates.splice(i, 1)[0], e])
        else {
          const cols = ['make', 'model', 'year', ...Object.keys(COLS), 'normalized_model']
          const vals = [...cols.slice(0, -1).map((c) => e.row[c]), normModel(e.row.model)]
          const { rows } = await client.query(
            `INSERT INTO public.vehicles (${cols.join(', ')}) VALUES (${cols.map((_, j) => `$${j + 1}`).join(', ')}) RETURNING id`,
            vals,
          )
          extras.push([rows[0].id, e.extra])
          stats.inserted++
          const s = slug(e.row)
          if (!oldSlugs.has(s)) newSlugs.add(s)
        }
      }
      stats.keptUnmatched += candidates.length
      for (const [d, e] of pairs) {
        const changed = Object.keys(COLS).filter((c) => !same(d[c], e.row[c]))
        if (changed.length) {
          for (const c of changed) stats.fieldChanges[c] = (stats.fieldChanges[c] || 0) + 1
          await client.query(
            `UPDATE public.vehicles SET ${changed.map((c, j) => `${c} = $${j + 2}`).join(', ')} WHERE id = $1`,
            [d.id, ...changed.map((c) => e.row[c])],
          )
          stats.updated++
        } else stats.unchanged++
        extras.push([d.id, e.extra])
      }
    }
    // DB rows whose key no longer exists in the EPA file at all
    for (const [k, list] of dbByKey) if (!epaByKey.has(k)) stats.keptUnmatched += list.length

    // 5. vehicle_extra upsert (batched; only rows that actually differ are rewritten)
    const ecols = Object.keys(EXTRA)
    for (let i = 0; i < extras.length; i += 2000) {
      const batch = extras.slice(i, i + 2000).map(([id, x]) => ({ vehicle_id: id, ...x }))
      const { rowCount } = await client.query(
        `INSERT INTO vehicle_data.vehicle_extra (vehicle_id, ${ecols.join(', ')})
         SELECT vehicle_id, ${ecols.join(', ')} FROM json_populate_recordset(null::vehicle_data.vehicle_extra, $1::json)
         ON CONFLICT (vehicle_id) DO UPDATE SET ${ecols.map((c) => `${c} = EXCLUDED.${c}`).join(', ')}, updated_at = now()
         WHERE (${ecols.map((c) => `vehicle_extra.${c}`).join(', ')}) IS DISTINCT FROM (${ecols.map((c) => `EXCLUDED.${c}`).join(', ')})`,
        [JSON.stringify(batch)],
      )
      stats.extraUpserted += rowCount
    }

    await client.query(DRY ? 'ROLLBACK' : 'COMMIT')

    const byYear = {}
    for (const s of newSlugs) byYear[s.slice(0, 4)] = (byYear[s.slice(0, 4)] || 0) + 1
    log(`EPA rows (>= ${MIN_YEAR}): ${stats.epaRows}`)
    log(`Renamed (mangled names): ${stats.renamed} rows`, renamedSlugs.length ? `\n  ${renamedSlugs.join('\n  ')}` : '')
    log(`Updated: ${stats.updated} rows`, JSON.stringify(stats.fieldChanges))
    log(`Inserted: ${stats.inserted} rows, ${newSlugs.size} new page slugs`, JSON.stringify(byYear))
    log(`Unchanged: ${stats.unchanged}, kept (no longer in EPA file or extra duplicates): ${stats.keptUnmatched}`)
    log(`vehicle_extra rows written: ${stats.extraUpserted}`)
    if (!DRY && newSlugs.size) {
      mkdirSync(join(ROOT, 'logs'), { recursive: true })
      const out = join(ROOT, 'logs', `epa-vehicles-new-slugs-${new Date().toISOString().slice(0, 10)}.json`)
      writeFileSync(out, JSON.stringify([...newSlugs].sort(), null, 2))
      log(`New slugs written to ${out}`)
    }
    log(DRY ? 'Dry run finished, nothing was changed.' : 'Done.')
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    client.release()
  }
}

async function backup() {
  // Copy public.vehicles + vehicle_extra into vehicle_data before writing, keep the latest BACKUPS_KEPT copies.
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  await pool.query('CREATE SCHEMA IF NOT EXISTS vehicle_data')
  const name = `vehicles_backup_${stamp}`
  const { rows } = await pool.query(`SELECT to_regclass($1) AS t`, [`vehicle_data.${name}`])
  if (!rows[0].t) {
    await pool.query(`CREATE TABLE vehicle_data.${name} AS SELECT * FROM public.vehicles`)
    log(`Backup: vehicle_data.${name}`)
  } else log(`Backup vehicle_data.${name} already exists (kept)`)
  const { rows: old } = await pool.query(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'vehicle_data' AND tablename LIKE 'vehicles\\_backup\\_%' ORDER BY tablename DESC`,
  )
  for (const t of old.slice(BACKUPS_KEPT)) {
    await pool.query(`DROP TABLE vehicle_data.${t.tablename}`)
    log(`Dropped old backup vehicle_data.${t.tablename}`)
  }
}

try {
  if (!DRY) await backup()
  await main()
} catch (err) {
  console.error(`[${new Date().toISOString()}] EPA vehicle update FAILED:`, err instanceof Error ? err.stack : err)
  process.exitCode = 1
} finally {
  await pool.end()
}
