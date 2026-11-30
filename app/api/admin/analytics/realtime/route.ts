import { NextResponse } from 'next/server'
import { activeSessions, SESSION_TTL_MS } from '../../../../lib/analytics/realtimeStore'
import { requireAdmin } from '../../../../lib/analytics/adminGate'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  const denied = requireAdmin()
  if (denied) return denied
  const all = new URL(request.url).searchParams.get('all') === '1'

  const cutoff = Date.now() - SESSION_TTL_MS
  const sessions: Record<string, unknown>[] = []
  activeSessions.forEach((s, hash) => {
    // People only: the same rule as the daily counts (app/lib/analytics/humanFilter.ts).
    // Engaged is not enough on its own: scrapers on cloud servers fake a scroll
    // on one page. A person also has a real source, a second page, or a phone.
    // Desktop Linux never counts.
    const linuxDesktop = s.os === 'Linux' && s.deviceType === 'desktop'
    const realSource = !!s.source && s.source !== 'direct'
    const phone = s.deviceType === 'mobile' || s.os === 'iOS' || s.os === 'Android'
    const person = s.engaged && !linuxDesktop && (realSource || phone || (s.pages?.length || 0) >= 2)
    if (s.lastSeen >= cutoff && (all || person)) {
      sessions.push({
        sessionHash: hash.slice(0, 8) + '...',
        path: s.path,
        country: s.country,
        city: s.city,
        browser: s.browser,
        os: s.os,
        deviceType: s.deviceType,
        referrer: s.referrer,
        source: s.source || null,
        channel: s.channel || null,
        secondsAgo: Math.round((Date.now() - s.lastSeen) / 1000),
      })
    }
  })
  sessions.sort((a, b) => (a.secondsAgo as number) - (b.secondsAgo as number))

  const tally = (key: string) => {
    const m: Record<string, number> = {}
    for (const s of sessions) { const v = s[key] as string | null; if (v) m[v] = (m[v] || 0) + 1 }
    return Object.entries(m).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count)
  }

  return NextResponse.json({
    activeCount: sessions.length,
    sessions,
    byPage: tally('path'),
    byCountry: tally('country'),
    byDevice: tally('deviceType'),
  })
}
