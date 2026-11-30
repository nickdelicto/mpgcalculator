import { NextResponse } from 'next/server'
import { TABLE, PERSON } from './db'
import { requireAdmin, getDateRange, fillDays } from './adminGate'
import { pageviewScope, scoped, ET_DAY, Scope } from './humanFilter'

/**
 * Shared handler for the drill-down endpoints (page, source, channel,
 * referrer, location). `filter` returns an extra SQL condition for the
 * clicked row, using s.p(value) for its parameters, or null for a 400.
 */
export async function drillHandler(
  request: Request,
  label: string,
  filter: (params: URLSearchParams, s: Scope) => string | null,
  extra: (params: URLSearchParams) => Record<string, unknown>,
) {
  const denied = requireAdmin()
  if (denied) return denied

  const params = new URL(request.url).searchParams
  const probe = filter(params, { where: '', anyEvent: '', p: () => '$0' })
  if (probe === null) return NextResponse.json({ error: 'missing filter' }, { status: 400 })

  try {
    const { since, until } = getDateRange(params)
    const q = scoped(await pageviewScope(params, since, until))
    const f = (s: Scope) => `${s.where} AND ${filter(params, s)}`

    const [daily, pages, sources, referrers, countries, cities, browsers, os, devices, sessionStats] = await Promise.all([
      q((s) => `SELECT ${ET_DAY} AS day, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${f(s)} GROUP BY 1 ORDER BY 1`),
      q((s) => `SELECT path, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${f(s)} AND path IS NOT NULL GROUP BY path ORDER BY views DESC LIMIT 20`),
      q((s) => `SELECT COALESCE(source, 'unknown') AS source, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${f(s)} GROUP BY 1 ORDER BY views DESC LIMIT 15`),
      q((s) => `SELECT referrer, COUNT(*)::int AS views
                FROM ${TABLE} WHERE ${f(s)} AND referrer IS NOT NULL AND referrer != '' GROUP BY referrer ORDER BY views DESC LIMIT 15`),
      q((s) => `SELECT country, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${f(s)} AND country IS NOT NULL GROUP BY country ORDER BY views DESC LIMIT 15`),
      q((s) => `SELECT city, country, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${f(s)} AND city IS NOT NULL AND city != '' GROUP BY city, country ORDER BY views DESC LIMIT 15`),
      q((s) => `SELECT browser, COUNT(*)::int AS views
                FROM ${TABLE} WHERE ${f(s)} AND browser IS NOT NULL GROUP BY browser ORDER BY views DESC`),
      q((s) => `SELECT os, COUNT(*)::int AS views
                FROM ${TABLE} WHERE ${f(s)} AND os IS NOT NULL GROUP BY os ORDER BY views DESC`),
      q((s) => `SELECT device_type, COUNT(*)::int AS views
                FROM ${TABLE} WHERE ${f(s)} AND device_type IS NOT NULL GROUP BY device_type ORDER BY views DESC`),
      q((s) => `SELECT COUNT(DISTINCT session_hash)::int AS sessions,
                       ROUND(COUNT(*)::numeric / NULLIF(COUNT(DISTINCT session_hash), 0), 1)::float AS pages_per_session
                FROM ${TABLE} WHERE ${f(s)}`),
    ])

    return NextResponse.json({
      ...extra(params),
      since: since.toISOString(),
      until: until.toISOString(),
      sessions: sessionStats[0]?.sessions || 0,
      pagesPerSession: sessionStats[0]?.pages_per_session || 0,
      dailyViews: fillDays(daily, since, until),
      pages, sources, referrers, countries, cities, browsers, os, devices,
    })
  } catch (err) {
    console.error(`[analytics-${label}]`, err)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
