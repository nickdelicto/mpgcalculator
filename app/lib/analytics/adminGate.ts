import { NextResponse } from 'next/server'
import { cookies } from 'next/headers'

/**
 * Same check as the /bolingo pages (app/bolingo/layout.tsx): the admin_token
 * cookie set by /api/admin/login must equal ADMIN_SECRET. middleware.ts only
 * redirects /bolingo pages, it does not guard /api/admin/*, so every analytics
 * API route calls this itself. Open in local development, like the layout.
 */
export function isAdmin(): boolean {
  if (process.env.NODE_ENV === 'development') return true
  const secret = process.env.ADMIN_SECRET
  const token = cookies().get('admin_token')?.value
  return !!secret && !!token && token === secret
}

/** Returns a 401 response when the caller is not the admin, else null. */
export function requireAdmin(): NextResponse | null {
  return isAdmin() ? null : NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
}

// Convert a YYYY-MM-DD string interpreted in America/New_York to the UTC Date
// representing midnight ET on that day. Uses noon UTC as a reference to avoid DST edge cases.
// Reads the ET wall clock through Intl parts, so it does not depend on the
// server's own timezone (the sister's version assumed a UTC server clock).
const ET_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})
function etMidnightToUTC(dateStr: string): Date {
  const refUTC = new Date(`${dateStr}T12:00:00Z`)
  const p: Record<string, number> = {}
  for (const { type, value } of ET_PARTS.formatToParts(refUTC)) if (type !== 'literal') p[type] = Number(value)
  const etAsUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  const offsetMs = refUTC.getTime() - etAsUTC
  return new Date(new Date(`${dateStr}T00:00:00Z`).getTime() + offsetMs)
}

const YMD = /^\d{4}-\d{2}-\d{2}$/

/**
 * Returns { since, until } as JS Dates. All date math uses America/New_York
 * (EST/EDT) boundaries, the same convention as the sister sites so dashboards line up.
 *   - explicit start/end as YYYY-MM-DD: midnight ET to end-of-day ET
 *   - days=N: last N ET-days from start of today ET (capped at 365)
 */
export function getDateRange(params: URLSearchParams): { since: Date; until: Date } {
  const start = params.get('start')
  const end = params.get('end')
  if (start && end && YMD.test(start) && YMD.test(end)) {
    const since = etMidnightToUTC(start)
    const until = new Date(etMidnightToUTC(end).getTime() + 24 * 60 * 60 * 1000 - 1)
    return { since, until }
  }
  const d = Math.max(1, Math.min(parseInt(params.get('days') || '') || 30, 365))
  const todayET = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
  const todayMidnightUTC = etMidnightToUTC(todayET)
  const since = new Date(todayMidnightUTC.getTime() - (d - 1) * 24 * 60 * 60 * 1000)
  return { since, until: new Date() }
}

/** Every ET calendar day in the range, so the daily chart has no gaps. */
export function etDays(since: Date, until: Date): string[] {
  const out: string[] = []
  const last = until.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
  let cur = since.toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
  for (let i = 0; i < 400 && cur <= last; i++) {
    out.push(cur)
    const n = new Date(`${cur}T12:00:00Z`)
    n.setUTCDate(n.getUTCDate() + 1)
    cur = n.toISOString().slice(0, 10)
  }
  return out
}

/** Fill missing days with zeros so a quiet day shows as a dip, not a skipped point. */
export function fillDays(rows: { day: string; views: number; visitors: number }[], since: Date, until: Date) {
  const byDay = new Map(rows.map((r) => [r.day, r]))
  return etDays(since, until).map((day) => byDay.get(day) || { day, views: 0, visitors: 0 })
}
