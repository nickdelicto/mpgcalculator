import { pool, TABLE, PERSON } from './db'

// Which visitors count as people.
//
// The tracker runs in the browser, so the user-agent bot filter in the ingest
// route only drops the honest crawlers. Most of what reaches the table is
// headless browsers. Our nginx logs show 1,500 to 2,900 a day from JP, CN and
// SG networks posing as desktop Chrome, against roughly 27 real people a day
// (mostly Bing and DuckDuckGo searchers landing on /road-trip-cost-calculator
// and /fuel-savings-calculator). On the sister site (RN Jobs Remote) about 95%
// of pageviews on its first day were automated, including "visits from Google"
// that were all desktop Linux, one page each, in bursts minutes apart.
//
// The rule follows the usual analytics standard (GA4's "engaged" visitor): a
// visitor counts once they have done something a person does. The tracker
// sends one 'engaged' event per session on the first scroll, tap, click or key
// press (app/lib/analytics/siteTracker.ts). Bots that load a page and leave
// never send it.
//
// Engaged alone is not enough: on the sister site headless crawlers began
// scrolling 8 to 30 seconds after load. A person also has a real source, a
// second page, or a phone.
//
// Desktop Linux never counts. Linux crawlers on home-ISP proxies arrive with a
// google.com referrer and fake a scroll, and an all-time audit on the sister
// site (9,639 Linux visitors) found no real person among them. Admin visits are
// already excluded at collection, so the owner's own machine does not matter.
//
// This table started empty with the engaged event already in place, so the
// sister site's fallback rule for rows predating that event is not needed.
export const HUMAN_HAVING = `
  bool_or(event_type = 'engaged')
  AND (
    COUNT(DISTINCT path) FILTER (WHERE event_type = 'pageview') >= 2
    OR bool_or(source IS NOT NULL AND source NOT IN ('', 'direct'))
    OR bool_or(COALESCE(device_type, '') = 'mobile' OR COALESCE(os, '') IN ('iOS', 'Android'))
  )
  AND NOT bool_and(COALESCE(os, '') = 'Linux' AND COALESCE(device_type, '') = 'desktop')
`

async function humanKeys(since: Date, until: Date): Promise<string[]> {
  const { rows } = await pool.query(
    `WITH active AS (
       SELECT DISTINCT ${PERSON} AS k FROM ${TABLE}
       WHERE created_at >= $1 AND created_at <= $2
     )
     SELECT ${PERSON} AS k FROM ${TABLE}
     WHERE ${PERSON} IN (SELECT k FROM active)
     GROUP BY ${PERSON}
     HAVING ${HUMAN_HAVING}`,
    [since, until],
  )
  return rows.map((r) => r.k).filter(Boolean)
}

/**
 * WHERE fragment (with its parameters) for the admin analytics queries.
 *   where:    date range, pageviews only, and (unless ?all=1) people only
 *   anyEvent: the same without the pageview restriction (for taps)
 * Extra filter values are added with p(value), which returns the placeholder.
 */
export interface Scope {
  where: string
  anyEvent: string
  p: (value: unknown) => string
}

export interface BaseScope {
  where: string
  anyEvent: string
  params: unknown[]
}

export async function pageviewScope(params: URLSearchParams, since: Date, until: Date): Promise<BaseScope> {
  const values: unknown[] = [since, until]
  let people = ''
  if (params.get('all') !== '1') {
    values.push(await humanKeys(since, until))
    people = ` AND ${PERSON} = ANY($3::text[])`
  }
  const anyEvent = `created_at >= $1 AND created_at <= $2${people}`
  return { where: `${anyEvent} AND event_type = 'pageview'`, anyEvent, params: values }
}

/**
 * Returns a runner for queries inside a scope. Each query gets its own copy of
 * the parameters, so queries can run in parallel with different filters.
 *   const q = scoped(scope)
 *   q((s) => `SELECT ... FROM ${TABLE} WHERE ${s.where} AND path = ${s.p(path)}`)
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function scoped(base: BaseScope): (build: (s: Scope) => string) => Promise<any[]> {
  return (build) => {
    const values = [...base.params]
    const text = build({
      where: base.where,
      anyEvent: base.anyEvent,
      p(value: unknown) { values.push(value); return `$${values.length}` },
    })
    return pool.query(text, values).then((r) => r.rows)
  }
}

/** The ET calendar day of created_at, as text so it never shifts through a JS Date. */
export const ET_DAY = `to_char((created_at AT TIME ZONE 'America/New_York')::date, 'YYYY-MM-DD')`
