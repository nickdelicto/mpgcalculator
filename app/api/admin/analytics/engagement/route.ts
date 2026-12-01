import { NextResponse } from 'next/server'
import { TABLE } from '../../../../lib/analytics/db'
import { requireAdmin, getDateRange } from '../../../../lib/analytics/adminGate'
import { pageviewScope, scoped } from '../../../../lib/analytics/humanFilter'

export const dynamic = 'force-dynamic'

// Whitelisted dimensions (never interpolate the query param itself).
const ALLOWED_DIMENSIONS: Record<string, string> = {
  country: 'country',
  browser: 'browser',
  os: 'os',
  device: 'device_type',
  source: `COALESCE(source, 'direct')`,
  channel: `COALESCE(channel, 'Unknown')`,
  path: 'path',
}

// Session quality per dimension: sessions, pages per session, time on site, bounce.
export async function GET(request: Request) {
  const denied = requireAdmin()
  if (denied) return denied

  const params = new URL(request.url).searchParams
  const by = params.get('by') || 'country'
  const col = ALLOWED_DIMENSIONS[by]
  if (!col) {
    return NextResponse.json({ error: 'Invalid dimension. Use one of: ' + Object.keys(ALLOWED_DIMENSIONS).join(', ') }, { status: 400 })
  }

  try {
    const { since, until } = getDateRange(params)
    const q = scoped(await pageviewScope(params, since, until))
    // Grouped per session by the dimension of its first pageview, so a
    // session that crosses pages is not split into one-page "bounces".
    const rows = await q((s) => `
      WITH session_dim AS (
        SELECT session_hash,
               (ARRAY_AGG(${col} ORDER BY created_at))[1] AS dimension,
               COUNT(*) AS page_count,
               MIN(created_at) AS started,
               LEAST(3600, EXTRACT(EPOCH FROM (GREATEST(MAX(created_at), MAX(COALESCE(last_seen_at, created_at))) - MIN(created_at)))) AS duration_sec
        FROM ${TABLE}
        WHERE ${s.where} AND session_hash IS NOT NULL
        GROUP BY session_hash
      )
      SELECT dimension,
             COUNT(*)::int AS sessions,
             ROUND(AVG(page_count)::numeric, 1)::float AS avg_pages,
             ROUND(AVG(duration_sec))::int AS avg_duration,
             ROUND(100.0 * COUNT(*) FILTER (WHERE page_count = 1 AND duration_sec < 10 AND NOT EXISTS (SELECT 1 FROM ${TABLE} t WHERE t.session_hash = x.session_hash AND t.event_type = 'tap' AND t.created_at >= x.started AND t.created_at <= x.started + INTERVAL '6 hours')) / NULLIF(COUNT(*), 0))::int AS bounce_rate
      FROM session_dim x
      WHERE dimension IS NOT NULL
      GROUP BY dimension
      ORDER BY sessions DESC
      LIMIT 20`)
    return NextResponse.json({ by, since: since.toISOString(), until: until.toISOString(), rows })
  } catch (err) {
    console.error('[analytics-engagement]', err)
    return NextResponse.json({ error: (err as Error).message }, { status: 500 })
  }
}
