'use client'

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useState, useEffect, useRef, useCallback, ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts'
import { optOut } from '../../lib/analytics/siteTracker'

// Site traffic dashboard (first-party tracker, analytics.site_events).
// Ported from the sister site's /admin/analytics. Behind the /bolingo login
// (middleware.ts + ../layout.tsx); the APIs under /api/admin/analytics/* check
// the same admin cookie themselves.

const BLUE = '#2563eb'
const GREEN = '#059669'

const PERIODS: { label: string; value: number | string }[] = [
  { label: 'Today', value: 1 },
  { label: 'Yesterday', value: 'yesterday' },
  { label: '7d', value: 7 },
  { label: '30d', value: 30 },
  { label: '90d', value: 90 },
  { label: '180d', value: 180 },
  { label: '1yr', value: 365 },
  { label: 'Custom', value: 'custom' },
]

// Today's date in ET (YYYY-MM-DD), used by Yesterday and Custom
function getETDateString(date = new Date()) {
  return date.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
}

function yesterdayET() {
  const y = new Date(`${getETDateString()}T12:00:00Z`)
  y.setUTCDate(y.getUTCDate() - 1)
  return getETDateString(y)
}

function fmtDuration(sec: number) {
  if (!sec || sec <= 0) return '0s'
  const m = Math.floor(sec / 60)
  const s = sec % 60
  if (m === 0) return `${s}s`
  if (s === 0) return `${m}m`
  return `${m}m ${s}s`
}

// Days come back as YYYY-MM-DD in ET. Parse at noon so no timezone shifts the label.
function fmtDay(d: string) {
  return new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function countryFlag(code?: string | null) {
  if (!code || code.length !== 2) return ''
  return String.fromCodePoint(...code.toUpperCase().split('').map((c) => 0x1f1e6 + c.charCodeAt(0) - 65))
}

let countryNamesIntl: Intl.DisplayNames | null = null
function countryName(code?: string | null) {
  if (!code) return ''
  try {
    if (!countryNamesIntl) countryNamesIntl = new Intl.DisplayNames(['en'], { type: 'region' })
    return countryNamesIntl.of(code) || code
  } catch {
    return code
  }
}

function people(n: number) {
  return `${n} ${n === 1 ? 'person' : 'people'}`
}

// Network type badges. Datacenter is the one that matters, so it is the only
// one coloured as a warning.
const NETWORK_BADGE: Record<string, { text: string; cls: string }> = {
  datacenter: { text: 'datacenter', cls: 'bg-red-900/50 text-red-300' },
  isp: { text: 'isp', cls: 'bg-green-900/50 text-green-300' },
  mobile: { text: 'mobile', cls: 'bg-blue-900/50 text-blue-300' },
  edu: { text: 'edu', cls: 'bg-violet-900/50 text-violet-300' },
  unknown: { text: 'unknown', cls: 'bg-slate-700 text-slate-300' },
}

const browserColors: Record<string, string> = {
  Chrome: '#4285F4', Safari: '#e2e8f0', Firefox: '#FF7139',
  Edge: '#0078D7', Opera: '#FF1B2D', Samsung: '#1428A0',
  Brave: '#FB542B', Vivaldi: '#EF3939', DuckDuckGo: '#DE5833', Other: '#737373',
}
const deviceColors: Record<string, string> = { desktop: BLUE, mobile: GREEN, tablet: '#d97706' }

function StatCard({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="bg-slate-800 rounded-lg shadow p-4">
      <div className="text-2xl font-semibold text-slate-100">{value}</div>
      <div className="text-xs text-slate-400 mt-1 uppercase tracking-wide">{label}</div>
    </div>
  )
}

function Panel({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="bg-slate-800 rounded-lg shadow p-5 min-w-0">
      <div className="flex justify-between items-center mb-3 gap-2">
        <h3 className="text-sm font-semibold text-slate-300">{title}</h3>
        {right}
      </div>
      {children}
    </div>
  )
}

function Empty({ text }: { text: string }) {
  return <div className="text-xs text-slate-500">{text}</div>
}

/** Tap-to-open bubble showing a full page path that is cut off in its row. */
function InfoTip({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) { setPos(null); return undefined }
    const id = requestAnimationFrame(() => {
      if (!btn.current || !tip.current) return
      const r = btn.current.getBoundingClientRect()
      const w = Math.min(280, window.innerWidth - 32)
      const h = tip.current.getBoundingClientRect().height || 60
      const left = Math.max(16, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 16))
      let top = r.bottom + 6
      if (top + h > window.innerHeight - 16) top = r.top - h - 6
      setPos({ top, left, width: w })
    })
    const close = (e: PointerEvent) => {
      if (tip.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node)) return
      setOpen(false)
    }
    const onScroll = () => setOpen(false)
    document.addEventListener('pointerdown', close)
    window.addEventListener('scroll', onScroll, { once: true, passive: true })
    return () => {
      cancelAnimationFrame(id)
      document.removeEventListener('pointerdown', close)
      window.removeEventListener('scroll', onScroll)
    }
  }, [open])
  return (
    <>
      <button ref={btn} type="button" aria-label="Show full page"
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o) }}
        className="flex-none w-5 h-5 ml-1 rounded-full border border-slate-600 text-slate-400 text-[11px] font-bold italic font-serif inline-flex items-center justify-center hover:bg-slate-700">i</button>
      {open && typeof document !== 'undefined' && createPortal(
        <div ref={tip} onClick={(e) => e.stopPropagation()}
          style={{ position: 'fixed', zIndex: 9998, ...(pos || { top: -9999, left: -9999, width: 280 }) }}
          className="bg-slate-800 border border-slate-700 rounded-lg shadow-lg px-3 py-2 text-xs text-slate-200 break-all select-text">
          {text}
        </div>,
        document.body,
      )}
    </>
  )
}

function ListRow({ label, count, pct, secondary, onClick, stacked }: {
  label: ReactNode; count: ReactNode; pct?: number | null; secondary?: string | null; onClick?: () => void; stacked?: boolean
}) {
  // Stacked (page paths): too long for a phone row, so the row stays one line
  // and an info icon opens the full path in a bubble.
  let shown = label
  if (stacked && typeof label === 'string') { try { shown = decodeURIComponent(label) } catch { /* keep raw */ } }
  return (
    <div onClick={onClick}
      className={`flex items-center gap-2 px-1 py-1.5 border-b border-slate-700 text-sm rounded ${onClick ? 'cursor-pointer hover:bg-blue-900/40' : ''}`}>
      <span className="flex items-center flex-1 min-w-0">
        <span className="text-slate-200 truncate">{shown}</span>
        {stacked && typeof shown === 'string' && <InfoTip text={shown} />}
      </span>
      {secondary != null && <span className="text-slate-500 text-xs whitespace-nowrap">{secondary}</span>}
      {pct != null && <span className="text-slate-500 text-xs w-9 text-right">{pct}%</span>}
      <span className="text-blue-300 font-semibold w-12 text-right">{count}</span>
    </div>
  )
}

function BarRow({ label, pct, color }: { label: string; pct: number; color?: string }) {
  return (
    <div className="mb-3">
      <div className="flex justify-between text-sm text-slate-300 mb-1">
        <span>{label}</span><span>{pct}%</span>
      </div>
      <div className="h-1.5 bg-slate-700 rounded overflow-hidden">
        <div className="h-full" style={{ width: `${pct}%`, background: color || BLUE }} />
      </div>
    </div>
  )
}

function pctList(rows: any[] = [], totalKey = 'views') {
  const total = rows.reduce((s, r) => s + (Number(r[totalKey]) || 0), 0)
  return rows.map((r) => ({ ...r, _pct: total > 0 ? Math.round((Number(r[totalKey]) / total) * 100) : 0 }))
}

function TrafficChart({ data, id }: { data: any[]; id: string }) {
  return (
    <div className="h-60">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ left: -20, right: 8, top: 8 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={BLUE} stopOpacity={0.35} />
              <stop offset="95%" stopColor={BLUE} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#334155" />
          <XAxis dataKey="day" stroke="#94a3b8" fontSize={11} tickFormatter={fmtDay} />
          <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
          <Tooltip labelFormatter={(d) => fmtDay(String(d))} contentStyle={{ background: '#0f172a', border: '1px solid #334155', color: '#e2e8f0' }} />
          <Area type="monotone" dataKey="views" stroke={BLUE} fill={`url(#${id})`} name="Views" />
          <Area type="monotone" dataKey="visitors" stroke={GREEN} fill="none" strokeDasharray="4 4" name="People" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

type Drill = { type: 'page' | 'source' | 'referrer' | 'channel' | 'location'; value?: string; country?: string; city?: string }

function drillTitle(drill: Drill) {
  if (drill.type === 'location') {
    return drill.city
      ? `${countryFlag(drill.country)} ${drill.city}, ${countryName(drill.country)}`
      : `${countryFlag(drill.country)} ${countryName(drill.country)}`
  }
  return drill.value || ''
}

const GRID = 'grid grid-cols-1 md:grid-cols-2 gap-4 mt-4'

function DrillView({ drill, data, loading, onBack, periodLabel }: {
  drill: Drill; data: any; loading: boolean; onBack: () => void; periodLabel: string
}) {
  return (
    <>
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <button onClick={onBack} className="text-blue-400 text-sm font-medium hover:underline">&larr; Back</button>
        <span className="text-lg font-semibold text-slate-100 truncate max-w-full">{drillTitle(drill)}</span>
        <span className="text-xs text-slate-500 uppercase">{drill.type}</span>
        <span className="text-xs text-slate-500 ml-auto">{periodLabel}</span>
      </div>

      {loading && <div className="text-slate-400 py-10 text-center">Loading...</div>}

      {!loading && data && (
        <>
          <div className="grid grid-cols-2 gap-4 mb-4">
            <StatCard label="Visits" value={(data.sessions || 0).toLocaleString()} />
            <StatCard label="Pages per visit" value={data.pagesPerSession || 0} />
          </div>
          <Panel title="Daily traffic"><TrafficChart data={data.dailyViews || []} id="drillGrad" /></Panel>

          <div className={GRID}>
            <Panel title="Pages">
              {pctList(data.pages).slice(0, 15).map((p) => (
                <ListRow key={p.path} stacked label={p.path} count={p.views} pct={p._pct} secondary={people(p.visitors)} />
              ))}
              {!data.pages?.length && <Empty text="No pages" />}
            </Panel>
            <Panel title="Sources">
              {pctList(data.sources).map((s) => (
                <ListRow key={s.source} label={s.source} count={s.views} pct={s._pct} secondary={people(s.visitors)} />
              ))}
              {!data.sources?.length && <Empty text="No sources" />}
            </Panel>
          </div>

          <div className={GRID}>
            <Panel title="Referrers">
              {(data.referrers || []).map((r: any) => (
                <ListRow key={r.referrer} label={r.referrer.replace(/^https?:\/\//, '').slice(0, 60)} count={r.views} />
              ))}
              {!data.referrers?.length && <Empty text="No referrers" />}
            </Panel>
            <Panel title="Countries">
              {(data.countries || []).map((c: any) => (
                <ListRow key={c.country} label={`${countryFlag(c.country)} ${countryName(c.country)}`} count={c.views} secondary={people(c.visitors)} />
              ))}
              {!data.countries?.length && <Empty text="No country data" />}
            </Panel>
          </div>

          <div className={GRID}>
            <Panel title="Cities">
              {(data.cities || []).map((c: any) => (
                <ListRow key={`${c.country}-${c.city}`} label={`${countryFlag(c.country)} ${c.city}`} count={c.views} secondary={people(c.visitors)} />
              ))}
              {!data.cities?.length && <Empty text="No city data" />}
            </Panel>
            <Panel title="Devices">
              {pctList(data.devices).map((d) => (
                <BarRow key={d.device_type} label={d.device_type} pct={d._pct} color={deviceColors[d.device_type]} />
              ))}
              {!data.devices?.length && <Empty text="No device data" />}
            </Panel>
          </div>

          <div className={GRID}>
            <Panel title="Browsers">
              {pctList(data.browsers).map((b) => (
                <BarRow key={b.browser} label={b.browser} pct={b._pct} color={browserColors[b.browser] || browserColors.Other} />
              ))}
              {!data.browsers?.length && <Empty text="No browser data" />}
            </Panel>
            <Panel title="Operating systems">
              {pctList(data.os).map((o) => (
                <BarRow key={o.os} label={o.os} pct={o._pct} color="#7c3aed" />
              ))}
              {!data.os?.length && <Empty text="No OS data" />}
            </Panel>
          </div>
        </>
      )}
    </>
  )
}

const ENGAGEMENT_DIMS = [
  { by: 'source', label: 'Source' },
  { by: 'channel', label: 'Channel' },
  { by: 'path', label: 'Landing page' },
  { by: 'country', label: 'Country' },
  { by: 'device', label: 'Device' },
  { by: 'browser', label: 'Browser' },
]

function EngagementTable({ period }: { period: string | null }) {
  const [by, setBy] = useState('source')
  const [rows, setRows] = useState<any[] | null>(null)
  useEffect(() => {
    if (!period) return
    let live = true
    setRows(null)
    fetch(`/api/admin/analytics/engagement?by=${by}&${period}`)
      .then((r) => (r.ok ? r.json() : { rows: [] }))
      .then((j) => { if (live) setRows(j.rows || []) })
      .catch(() => { if (live) setRows([]) })
    return () => { live = false }
  }, [by, period])
  return (
    <Panel title="Visit quality"
      right={
        <select value={by} onChange={(e) => setBy(e.target.value)}
          className="text-xs border border-slate-600 rounded px-2 py-1 bg-slate-800 text-slate-300">
          {ENGAGEMENT_DIMS.map((d) => <option key={d.by} value={d.by}>By {d.label.toLowerCase()}</option>)}
        </select>
      }>
      {rows === null && <Empty text="Loading..." />}
      {rows && rows.length === 0 && <Empty text="No visits in this period" />}
      {rows && rows.length > 0 && (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="text-left text-xs text-slate-400">
              <tr>
                <th className="py-1 pr-2 font-medium">{ENGAGEMENT_DIMS.find((d) => d.by === by)?.label}</th>
                <th className="py-1 px-2 font-medium text-right">Visits</th>
                <th className="py-1 px-2 font-medium text-right">Pages</th>
                <th className="py-1 px-2 font-medium text-right">Time</th>
                <th className="py-1 pl-2 font-medium text-right">Bounce</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-700">
              {rows.map((r) => {
                let dim = String(r.dimension)
                if (by === 'country') dim = `${countryFlag(dim)} ${countryName(dim)}`
                if (by === 'path') { try { dim = decodeURIComponent(dim) } catch { /* keep */ } }
                return (
                  <tr key={String(r.dimension)}>
                    <td className="py-1.5 pr-2 text-slate-200 max-w-[220px] truncate">{dim}</td>
                    <td className="py-1.5 px-2 text-right text-blue-300 font-semibold">{r.sessions}</td>
                    <td className="py-1.5 px-2 text-right text-slate-300">{r.avg_pages}</td>
                    <td className="py-1.5 px-2 text-right text-slate-300">{r.avg_duration != null ? fmtDuration(r.avg_duration) : '-'}</td>
                    <td className={`py-1.5 pl-2 text-right ${r.bounce_rate > 70 ? 'text-red-400' : 'text-slate-300'}`}>{r.bounce_rate}%</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

function PillButton({ active, onClick, children, color = 'blue' }: { active: boolean; onClick: () => void; children: ReactNode; color?: 'blue' | 'green' }) {
  const on = color === 'green' ? 'bg-emerald-600 text-white' : 'bg-blue-600 text-white'
  return (
    <button onClick={onClick}
      className={`px-3.5 py-1.5 rounded-md text-sm ${active ? `${on} font-semibold` : 'bg-slate-800 text-slate-300 shadow-sm hover:bg-slate-700/60'}`}>
      {children}
    </button>
  )
}

export default function SiteAnalyticsAdmin() {
  const [days, setDays] = useState<number | string>(1) // Default to Today
  // People only by default: bots that never scroll, tap or type are hidden.
  // See app/lib/analytics/humanFilter.ts. "Everything" shows the raw table (?all=1).
  const [showAll, setShowAll] = useState(false)
  const allParam = showAll ? '&all=1' : ''
  const [customStart, setCustomStart] = useState('')
  const [customEnd, setCustomEnd] = useState('')
  const [customApplied, setCustomApplied] = useState<{ start: string; end: string } | null>(null)
  const [data, setData] = useState<any>(null)
  const [realtime, setRealtime] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [drill, setDrill] = useState<Drill | null>(null)
  const [drillData, setDrillData] = useState<any>(null)
  const [drillLoading, setDrillLoading] = useState(false)

  // Opening the dashboard marks this browser as the owner's, so its visits
  // to the public site are never counted (the server also does this whenever
  // the admin cookie is present).
  useEffect(() => { optOut() }, [])

  // The date-range query used by every endpoint, mirroring the selector.
  const periodQuery = useCallback((): string | null => {
    let q: string
    if (days === 'custom') {
      if (!customApplied) return null
      q = `start=${customApplied.start}&end=${customApplied.end}`
    } else if (days === 'yesterday') {
      const ymd = yesterdayET()
      q = `start=${ymd}&end=${ymd}`
    } else {
      q = `days=${days}`
    }
    return q + allParam
  }, [days, customApplied, allParam])

  const fetchDashboard = useCallback(async () => {
    const period = periodQuery()
    if (!period) { setLoading(false); return }
    setLoading(true)
    setError(null)
    try {
      const r = await fetch(`/api/admin/analytics/dashboard?${period}`)
      if (!r.ok) {
        const t = await r.text()
        throw new Error(`HTTP ${r.status}: ${t.slice(0, 200)}`)
      }
      setData(await r.json())
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setLoading(false)
    }
  }, [periodQuery])

  const fetchRealtime = useCallback(async () => {
    try {
      const r = await fetch(`/api/admin/analytics/realtime?${allParam.slice(1)}`)
      if (r.ok) setRealtime(await r.json())
    } catch { /* swallow */ }
  }, [allParam])

  const fetchDrill = useCallback(async (d: Drill) => {
    const period = periodQuery()
    if (!period) return
    setDrillLoading(true)
    setDrillData(null)
    try {
      const enc = encodeURIComponent
      let url: string
      if (d.type === 'page') url = `/api/admin/analytics/page?path=${enc(d.value!)}`
      else if (d.type === 'source') url = `/api/admin/analytics/source?source=${enc(d.value!)}`
      else if (d.type === 'channel') url = `/api/admin/analytics/channel?channel=${enc(d.value!)}`
      else if (d.type === 'referrer') url = `/api/admin/analytics/referrer?referrer=${enc(d.value!)}`
      else url = `/api/admin/analytics/location?country=${enc(d.country!)}${d.city ? `&city=${enc(d.city)}` : ''}`
      const r = await fetch(`${url}&${period}`)
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      setDrillData(await r.json())
    } catch (e) {
      setError(`Drill-down failed: ${(e as Error).message}`)
    } finally {
      setDrillLoading(false)
    }
  }, [periodQuery])

  useEffect(() => { if (drill) fetchDrill(drill) }, [drill, fetchDrill])
  useEffect(() => { fetchDashboard() }, [fetchDashboard])
  useEffect(() => {
    fetchRealtime()
    const i = setInterval(fetchRealtime, 30_000)
    return () => clearInterval(i)
  }, [fetchRealtime])

  const periodLabel = days === 'custom' && customApplied
    ? `${customApplied.start} to ${customApplied.end}`
    : PERIODS.find((p) => p.value === days)?.label || `${days}d`

  return (
    <div className="bg-slate-900 text-slate-200 min-h-screen [color-scheme:dark]">
    <div className="max-w-7xl mx-auto py-6 px-4">
      <div className="mb-4">
        <h2 className="text-lg font-semibold text-slate-100">Site traffic</h2>
        <p className="text-sm text-slate-400">
          {showAll ? 'Everything, bots included' : 'People only, meaning visitors who scrolled, tapped or typed'}
        </p>
      </div>

      {/* Period selector */}
      <div className="flex gap-2 mb-3 flex-wrap">
        {PERIODS.map((p) => (
          <PillButton key={p.label} active={days === p.value} onClick={() => setDays(p.value)}>{p.label}</PillButton>
        ))}
      </div>

      {/* People vs everything */}
      <div className="flex gap-2 mb-5 flex-wrap">
        {[{ v: false, label: 'People only' }, { v: true, label: 'Everything (incl. bots)' }].map((o) => (
          <PillButton key={o.label} color="green" active={showAll === o.v} onClick={() => setShowAll(o.v)}>{o.label}</PillButton>
        ))}
      </div>

      {/* Custom date range */}
      {days === 'custom' && (
        <div className="flex items-center gap-2 mb-5 p-3 bg-slate-800 rounded-lg shadow flex-wrap">
          <input type="date" value={customStart} max={getETDateString()} onChange={(e) => setCustomStart(e.target.value)}
            className="px-2 py-1.5 rounded border border-slate-600 text-sm" />
          <span className="text-slate-400 text-sm">to</span>
          <input type="date" value={customEnd} max={getETDateString()} onChange={(e) => setCustomEnd(e.target.value)}
            className="px-2 py-1.5 rounded border border-slate-600 text-sm" />
          <button
            onClick={() => setCustomApplied({ start: customStart, end: customEnd })}
            disabled={!customStart || !customEnd || customStart > customEnd}
            className="px-4 py-1.5 rounded bg-blue-600 text-white text-sm font-semibold disabled:bg-gray-300 disabled:cursor-not-allowed">
            Apply
          </button>
          <span className="text-slate-500 text-xs ml-auto">Dates in EST/EDT</span>
        </div>
      )}

      {drill && (
        <DrillView drill={drill} data={drillData} loading={drillLoading} periodLabel={periodLabel}
          onBack={() => { setDrill(null); setDrillData(null) }} />
      )}

      {/* Realtime */}
      {!drill && realtime && (
        <div className="bg-slate-800 rounded-lg shadow p-4 mb-5">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
            <span className="text-sm font-semibold text-slate-100">
              {realtime.activeCount} {realtime.activeCount === 1 ? (showAll ? 'visitor' : 'person') : (showAll ? 'visitors' : 'people')} on the site right now
            </span>
          </div>
          {realtime.sessions?.length > 0 && (
            <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-2">
              {realtime.sessions.slice(0, 12).map((v: any, i: number) => {
                let page = v.path || ''
                try { page = decodeURIComponent(page) } catch { /* keep raw */ }
                const place = [v.city, v.country && v.country !== 'US' ? countryName(v.country) : null].filter(Boolean).join(', ') || 'Unknown city'
                return (
                  <div key={i} className="text-xs text-slate-400 leading-snug min-w-0">
                    <div>
                      <span className="text-slate-200 font-semibold">{countryFlag(v.country)} {place}</span>
                      {' · '}{v.deviceType || '?'}{v.os ? ` (${v.os})` : ''}
                      {' · '}from {v.source || 'direct'}
                    </div>
                    <div className="flex items-center min-w-0">
                      <span className="truncate">{page}</span>
                      <InfoTip text={page} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {error && <div className="p-4 bg-red-950/50 border border-red-800 text-red-300 rounded-lg mb-5 text-sm">Error loading dashboard. {error}</div>}

      {loading && !data && !drill && <div className="text-slate-400 py-10 text-center">Loading data...</div>}
      {days === 'custom' && !customApplied && !drill && <div className="text-slate-400 py-6 text-center text-sm">Pick a start and end date, then Apply.</div>}

      {!drill && data && (
        <div className={loading ? 'opacity-60 transition-opacity' : ''}>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
            <StatCard label={showAll ? 'Visitors' : 'People'} value={(data.totals.unique_visitors || 0).toLocaleString()} />
            <StatCard label="Visits" value={(data.totals.sessions || 0).toLocaleString()} />
            <StatCard label="Pageviews" value={(data.totals.pageviews || 0).toLocaleString()} />
            <StatCard label="Taps and events" value={data.eventTypes.reduce((s: number, e: any) => s + Number(e.count), 0).toLocaleString()} />
          </div>

          {/* Engagement strip */}
          <div className="bg-slate-800 rounded-lg shadow p-5 mb-4">
            <div className="text-sm font-semibold text-slate-300 mb-3">Engagement</div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <div className="text-xl font-semibold text-slate-100">{fmtDuration(data.engagement.avgSessionDuration)}</div>
                <div className="text-xs text-slate-400 uppercase">Avg visit</div>
              </div>
              <div>
                <div className="text-xl font-semibold text-slate-100">{data.engagement.avgPagesPerSession}</div>
                <div className="text-xs text-slate-400 uppercase">Pages per visit</div>
              </div>
              <div>
                <div className={`text-xl font-semibold ${data.engagement.bounceRate > 70 ? 'text-red-400' : 'text-slate-100'}`}>{data.engagement.bounceRate}%</div>
                <div className="text-xs text-slate-400 uppercase">Bounce rate</div>
              </div>
              <div>
                <div className="text-xl font-semibold text-slate-100">
                  {data.engagement.totalKnownVisitors > 0
                    ? Math.round((data.engagement.returningVisitors / data.engagement.totalKnownVisitors) * 100)
                    : 0}%
                </div>
                <div className="text-xs text-slate-400 uppercase">Returning</div>
              </div>
            </div>
          </div>

          <Panel title="Daily traffic"><TrafficChart data={data.dailyViews} id="mainGrad" /></Panel>

          <div className={GRID}>
            <Panel title="Top pages (click to drill down)">
              {pctList(data.topPages).slice(0, 10).map((p) => (
                <ListRow key={p.path} stacked label={p.path} count={p.views} pct={p._pct} secondary={people(p.visitors)}
                  onClick={() => setDrill({ type: 'page', value: p.path })} />
              ))}
              {!data.topPages.length && <Empty text="No pageviews in this period" />}
            </Panel>
            <Panel title="Channels (click to drill down)">
              {pctList(data.channels).map((c) => (
                <ListRow key={c.channel} label={c.channel} count={c.views} pct={c._pct} secondary={people(c.visitors)}
                  onClick={() => setDrill({ type: 'channel', value: c.channel })} />
              ))}
              {!data.channels.length && <Empty text="No channels in this period" />}
            </Panel>
          </div>

          <div className={GRID}>
            <Panel title="Sources (click to drill down)">
              {pctList(data.sources).map((s) => (
                <ListRow key={s.source} label={s.source} count={s.views} pct={s._pct} secondary={people(s.visitors)}
                  onClick={() => setDrill({ type: 'source', value: s.source })} />
              ))}
              {!data.sources.length && <Empty text="No sources in this period" />}
            </Panel>
            <Panel title="Referrers (click to drill down)">
              {data.topReferrers.slice(0, 12).map((r: any) => (
                <ListRow key={r.referrer} label={r.referrer.replace(/^https?:\/\//, '').slice(0, 60)} count={r.views}
                  onClick={() => setDrill({ type: 'referrer', value: r.referrer })} />
              ))}
              {!data.topReferrers.length && <Empty text="No referrers in this period" />}
            </Panel>
          </div>

          <div className={GRID}>
            <Panel title="Countries (click to drill down)">
              {pctList(data.countryBreakdown).map((c) => (
                <ListRow key={c.country} label={`${countryFlag(c.country)} ${countryName(c.country)}`} count={c.views} pct={c._pct} secondary={people(c.visitors)}
                  onClick={() => setDrill({ type: 'location', country: c.country })} />
              ))}
              {!data.countryBreakdown.length && <Empty text="No geo data yet (localhost has no IP geo)" />}
            </Panel>
            <Panel title="Cities (click to drill down)">
              {data.cityBreakdown.slice(0, 12).map((c: any) => (
                <ListRow key={`${c.country}-${c.city}`} label={`${countryFlag(c.country)} ${c.city}`} count={c.views} secondary={people(c.visitors)}
                  onClick={() => setDrill({ type: 'location', country: c.country, city: c.city })} />
              ))}
              {!data.cityBreakdown.length && <Empty text="No city data yet" />}
            </Panel>
          </div>

          <div className={GRID}>
            {/* First touch, not last click. Ranked by visitors. */}
            <Panel title="First touch (how they first found us)">
              {(data.firstTouchBreakdown || []).map((f: any) => (
                <ListRow key={f.first_touch} label={f.first_touch} count={f.visitors} secondary={`${f.views} pv`} />
              ))}
              {!data.firstTouchBreakdown?.length && <Empty text="No first-touch data yet" />}
            </Panel>
            {/* Networks. The type badge is the point: a country cannot tell a
                person on Comcast from a scraper on a rented VM, an ASN can.
                Empty until the domain is on Cloudflare (x-visitor-asn). */}
            <Panel title="Networks">
              {(() => {
                const nets: any[] = data.networkBreakdown || []
                const total = nets.reduce((a, n) => a + n.views, 0)
                const dc = nets.filter((n) => n.type === 'datacenter').reduce((a, n) => a + n.views, 0)
                const unknown = nets.filter((n) => n.asn === null).reduce((a, n) => a + n.views, 0)
                if (!nets.length) return <Empty text="No network data yet" />
                if (unknown === total) {
                  return <Empty text="Not recorded yet. Network (ASN) comes from Cloudflare, so it fills in once the domain moves there." />
                }
                return (
                  <>
                    <div className="text-xs text-slate-400 mb-2">
                      <strong className={dc / (total || 1) > 0.3 ? 'text-red-400' : 'text-emerald-400'}>
                        {total ? Math.round((dc / total) * 100) : 0}% datacenter
                      </strong>
                      {unknown > 0 && <span> · {Math.round((unknown / (total || 1)) * 100)}% unrecorded</span>}
                    </div>
                    {pctList(nets).map((n) => {
                      const badge = NETWORK_BADGE[n.type] || NETWORK_BADGE.unknown
                      return (
                        <ListRow key={n.asn === null ? 'unknown' : n.asn}
                          label={<>{n.label}<span className={`ml-1.5 text-[10px] font-bold px-1.5 py-px rounded-full uppercase ${badge.cls}`}>{badge.text}</span></>}
                          count={n.views} pct={n._pct} secondary={people(n.visitors)} />
                      )
                    })}
                  </>
                )
              })()}
            </Panel>
          </div>

          <div className={GRID}>
            <Panel title="Browsers">
              {pctList(data.browserBreakdown).map((b) => (
                <BarRow key={b.browser} label={b.browser} pct={b._pct} color={browserColors[b.browser] || browserColors.Other} />
              ))}
              {!data.browserBreakdown.length && <Empty text="No browser data" />}
            </Panel>
            <Panel title="Devices">
              {pctList(data.deviceBreakdown).map((d) => (
                <BarRow key={d.device_type} label={d.device_type} pct={d._pct} color={deviceColors[d.device_type]} />
              ))}
              {!data.deviceBreakdown.length && <Empty text="No device data" />}
            </Panel>
          </div>

          <div className={GRID}>
            <Panel title="Operating systems">
              {pctList(data.osBreakdown).map((o) => (
                <BarRow key={o.os} label={o.os} pct={o._pct} color="#7c3aed" />
              ))}
              {!data.osBreakdown.length && <Empty text="No OS data" />}
            </Panel>
            <Panel title="Entry pages">
              {data.entryPages.slice(0, 12).map((p: any) => (
                <ListRow key={p.path} stacked label={p.path} count={p.entries} />
              ))}
              {!data.entryPages.length && <Empty text="No entry data yet" />}
            </Panel>
          </div>

          <div className={GRID}>
            <Panel title="What people tap">
              {(data.taps || []).map((t: any) => (
                <ListRow key={t.tap} stacked label={t.tap} count={t.taps} secondary={people(t.visitors)} />
              ))}
              {!data.taps?.length && <Empty text="No taps in this period" />}
            </Panel>
            <Panel title="Campaigns (UTM)">
              {(data.utmSources || []).map((u: any, i: number) => (
                <ListRow key={i} label={[u.utm_source, u.utm_medium, u.utm_campaign].filter(Boolean).join(' / ')} count={u.views} />
              ))}
              {!data.utmSources?.length && <Empty text="No tagged links in this period" />}
            </Panel>
          </div>

          <div className="mt-4">
            <EngagementTable period={periodQuery()} />
          </div>

          <div className="mt-6 text-xs text-slate-500 text-center">
            Period {new Date(data.since).toLocaleDateString()} to {new Date(data.until).toLocaleDateString()}
            {' · '}
            Updated {new Date().toLocaleTimeString()}
          </div>
        </div>
      )}
    </div>
    </div>
  )
}
