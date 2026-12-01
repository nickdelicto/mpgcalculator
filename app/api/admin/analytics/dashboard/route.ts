import { NextResponse } from 'next/server'
import { TABLE, PERSON } from '../../../../lib/analytics/db'
import { requireAdmin, getDateRange, fillDays } from '../../../../lib/analytics/adminGate'
import { pageviewScope, scoped, ET_DAY } from '../../../../lib/analytics/humanFilter'
import { describeAsn } from '../../../../lib/analytics/asnNames'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const denied = requireAdmin()
  if (denied) return denied

  try {
    const params = new URL(request.url).searchParams
    const { since, until } = getDateRange(params)
    const scope = await pageviewScope(params, since, until)
    const q = scoped(scope)

    const [
      totalsRows, dailyRows, topPagesRows, topReferrersRows, deviceRows, utmRows,
      eventTypeRows, countryRows, browserRows, osRows, cityRows, entryRows,
      sourceRows, channelRows, sessionDurRows, pagesPerSessionRows, bounceRows,
      returningRows, networkRows, firstTouchRows, tapRows,
    ] = await Promise.all([
      q((s) => `SELECT COUNT(*)::int AS pageviews,
                       COUNT(DISTINCT ${PERSON})::int AS unique_visitors,
                       COUNT(DISTINCT session_hash)::int AS sessions
                FROM ${TABLE} WHERE ${s.where}`),
      q((s) => `SELECT ${ET_DAY} AS day, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${s.where} GROUP BY 1 ORDER BY 1`),
      q((s) => `SELECT path, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${s.where} AND path IS NOT NULL
                GROUP BY path ORDER BY views DESC LIMIT 20`),
      q((s) => `SELECT referrer, COUNT(*)::int AS views
                FROM ${TABLE} WHERE ${s.where} AND referrer IS NOT NULL AND referrer != ''
                GROUP BY referrer ORDER BY views DESC LIMIT 15`),
      q((s) => `SELECT device_type, COUNT(*)::int AS views
                FROM ${TABLE} WHERE ${s.where} AND device_type IS NOT NULL
                GROUP BY device_type ORDER BY views DESC`),
      q((s) => `SELECT utm_source, utm_medium, utm_campaign, COUNT(*)::int AS views
                FROM ${TABLE} WHERE ${s.where} AND utm_source IS NOT NULL
                GROUP BY 1, 2, 3 ORDER BY views DESC LIMIT 15`),
      // Non-pageview events (taps, named events) by the same people
      q((s) => `SELECT event_type, COUNT(*)::int AS count
                FROM ${TABLE} WHERE ${s.anyEvent} AND event_type NOT IN ('pageview', 'engaged')
                GROUP BY event_type ORDER BY count DESC`),
      q((s) => `SELECT country, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${s.where} AND country IS NOT NULL
                GROUP BY country ORDER BY views DESC LIMIT 20`),
      q((s) => `SELECT browser, COUNT(*)::int AS views
                FROM ${TABLE} WHERE ${s.where} AND browser IS NOT NULL
                GROUP BY browser ORDER BY views DESC`),
      q((s) => `SELECT os, COUNT(*)::int AS views
                FROM ${TABLE} WHERE ${s.where} AND os IS NOT NULL
                GROUP BY os ORDER BY views DESC`),
      q((s) => `SELECT city, country, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${s.where} AND city IS NOT NULL AND city != ''
                GROUP BY city, country ORDER BY views DESC LIMIT 20`),
      q((s) => `SELECT path, COUNT(*)::int AS entries
                FROM ${TABLE} WHERE ${s.where} AND is_entry = TRUE AND path IS NOT NULL
                GROUP BY path ORDER BY entries DESC LIMIT 15`),
      q((s) => `SELECT COALESCE(source, 'unknown') AS source, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${s.where}
                GROUP BY 1 ORDER BY views DESC LIMIT 20`),
      q((s) => `SELECT COALESCE(channel, 'Unknown') AS channel, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${s.where}
                GROUP BY 1 ORDER BY views DESC`),
      q((s) => `SELECT ROUND(AVG(duration_sec))::int AS avg_session_duration,
                       ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY duration_sec))::int AS median_session_duration
                FROM (
                  SELECT session_hash, LEAST(3600, EXTRACT(EPOCH FROM (GREATEST(MAX(created_at), MAX(COALESCE(last_seen_at, created_at))) - MIN(created_at)))) AS duration_sec
                  FROM ${TABLE} WHERE ${s.where} AND session_hash IS NOT NULL
                  GROUP BY session_hash
                ) sessions`),
      q((s) => `SELECT ROUND(AVG(page_count)::numeric, 1)::float AS avg_pages_per_session,
                       ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY page_count)::numeric, 1)::float AS median_pages_per_session
                FROM (
                  SELECT session_hash, COUNT(*) AS page_count
                  FROM ${TABLE} WHERE ${s.where} AND session_hash IS NOT NULL
                  GROUP BY session_hash
                ) sessions`),
      // Bounce = not engaged, as in GA4: one page, under 10 seconds, no taps.
      q((s) => `SELECT COUNT(*)::int AS total_sessions,
                       (COUNT(*) FILTER (WHERE page_count = 1 AND duration_sec < 10 AND NOT EXISTS (SELECT 1 FROM ${TABLE} t WHERE t.session_hash = x.session_hash AND t.event_type = 'tap' AND t.created_at >= x.started AND t.created_at <= x.started + INTERVAL '6 hours')))::int AS bounced_sessions
                FROM (
                  SELECT session_hash, COUNT(*) AS page_count, MIN(created_at) AS started, LEAST(3600, EXTRACT(EPOCH FROM (GREATEST(MAX(created_at), MAX(COALESCE(last_seen_at, created_at))) - MIN(created_at)))) AS duration_sec
                  FROM ${TABLE} WHERE ${s.where} AND session_hash IS NOT NULL
                  GROUP BY session_hash
                ) x`),
      q((s) => `SELECT COUNT(DISTINCT visitor_id)::int AS total_known_visitors,
                       (COUNT(DISTINCT visitor_id) FILTER (WHERE session_count > 1))::int AS returning_visitors
                FROM (
                  SELECT visitor_id, COUNT(DISTINCT session_hash) AS session_count
                  FROM ${TABLE} WHERE ${s.where} AND visitor_id IS NOT NULL
                  GROUP BY visitor_id
                ) visitors`),
      // Which networks the traffic came from. asn is null until the domain is
      // on Cloudflare (x-visitor-asn Transform Rule), and nulls group as
      // "unknown", which is honest rather than hidden.
      q((s) => `SELECT asn::text AS asn, COUNT(*)::int AS views, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${s.where}
                GROUP BY asn ORDER BY views DESC LIMIT 25`),
      // Where a visitor FIRST came from, as opposed to the referrer of this
      // particular pageview. Ranked by visitors rather than pageviews, so one
      // scraper hammering 500 pages cannot bury a referrer that sent 40 people.
      q((s) => `SELECT first_touch, COUNT(*)::int AS views, COUNT(DISTINCT visitor_id)::int AS visitors
                FROM ${TABLE} WHERE ${s.where} AND first_touch IS NOT NULL
                GROUP BY first_touch ORDER BY visitors DESC, views DESC LIMIT 20`),
      // What people tap: "{area}:{label}>{destination}" (siteTracker.ts)
      q((s) => `SELECT path AS tap, COUNT(*)::int AS taps, COUNT(DISTINCT ${PERSON})::int AS visitors
                FROM ${TABLE} WHERE ${s.anyEvent} AND event_type = 'tap' AND path IS NOT NULL
                GROUP BY path ORDER BY taps DESC LIMIT 20`),
    ])

    const totalSessions = bounceRows[0]?.total_sessions || 0
    const bounced = bounceRows[0]?.bounced_sessions || 0

    return NextResponse.json({
      since: since.toISOString(),
      until: until.toISOString(),
      peopleOnly: params.get('all') !== '1',
      totals: totalsRows[0] || { pageviews: 0, unique_visitors: 0, sessions: 0 },
      dailyViews: fillDays(dailyRows, since, until),
      topPages: topPagesRows,
      topReferrers: topReferrersRows,
      deviceBreakdown: deviceRows,
      utmSources: utmRows,
      eventTypes: eventTypeRows,
      countryBreakdown: countryRows,
      browserBreakdown: browserRows,
      osBreakdown: osRows,
      cityBreakdown: cityRows,
      firstTouchBreakdown: firstTouchRows,
      networkBreakdown: networkRows.map((r) => {
        const d = describeAsn(r.asn)
        return { asn: d.asn, label: d.label, type: d.type, views: r.views, visitors: r.visitors }
      }),
      entryPages: entryRows,
      sources: sourceRows,
      channels: channelRows,
      taps: tapRows,
      engagement: {
        avgSessionDuration: sessionDurRows[0]?.avg_session_duration || 0,
        medianSessionDuration: sessionDurRows[0]?.median_session_duration || 0,
        avgPagesPerSession: pagesPerSessionRows[0]?.avg_pages_per_session || 0,
        medianPagesPerSession: pagesPerSessionRows[0]?.median_pages_per_session || 0,
        bounceRate: totalSessions > 0 ? Math.round((bounced / totalSessions) * 100) : 0,
        totalSessions,
        bouncedSessions: bounced,
        totalKnownVisitors: returningRows[0]?.total_known_visitors || 0,
        returningVisitors: returningRows[0]?.returning_visitors || 0,
      },
    })
  } catch (err) {
    console.error('[analytics-dashboard]', err)
    return NextResponse.json({ error: 'Failed to load dashboard', message: (err as Error).message }, { status: 500 })
  }
}
