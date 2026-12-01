import { NextResponse } from 'next/server'
import { cookies, headers } from 'next/headers'
import geoip from 'geoip-lite'
import { pool, TABLE } from '../../../lib/analytics/db'
import { activeSessions, SESSION_TTL_MS } from '../../../lib/analytics/realtimeStore'

// Public ingest endpoint for the first-party tracker (app/lib/analytics/siteTracker.ts).
// No auth. Size limited, rate limited per IP, and it always answers 200 so a
// failure here never shows up as an error in a visitor's console.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Bot detection: silently drop honest crawlers by user agent. Headless
// browsers posing as desktop Chrome get through this and are handled by the
// people filter at query time (app/lib/analytics/humanFilter.ts).
const BOT_PATTERN = /bot|crawl|spider|slurp|mediapartners|lighthouse|pagespeed|headless|phantom|prerender|wget|curl|httpie|python-requests|python-urllib|aiohttp|go-http|java\/|okhttp|node-fetch|axios|undici|scrapy|ahrefsbot|semrushbot|dotbot|mj12bot|yandexbot|baiduspider|duckduckbot|facebookexternalhit|twitterbot|linkedinbot|whatsapp|telegrambot|discordbot|applebot|bytespider|petalbot|gptbot|claudebot|perplexitybot/i

function isBot(ua: string | null) {
  if (!ua) return true
  return BOT_PATTERN.test(ua)
}

function parseBrowser(ua: string | null) {
  if (!ua) return null
  // In-app browsers first: they also say "Chrome"/"Safari", and they are the
  // usual reason a visit arrives with no referrer (shown as "direct").
  if (/\bGSA\//.test(ua)) return 'Google app'
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook app'
  if (/Instagram/i.test(ua)) return 'Instagram app'
  if (/LinkedInApp/i.test(ua)) return 'LinkedIn app'
  if (/Snapchat/i.test(ua)) return 'Snapchat app'
  if (/TikTok|musical_ly|BytedanceWebview/i.test(ua)) return 'TikTok app'
  if (/Pinterest/i.test(ua)) return 'Pinterest app'
  if (/; wv\)/.test(ua)) return 'In-app (Android)'
  if (/Edg\//i.test(ua)) return 'Edge'
  if (/OPR\//i.test(ua) || /Opera/i.test(ua)) return 'Opera'
  if (/SamsungBrowser/i.test(ua)) return 'Samsung'
  if (/UCBrowser/i.test(ua)) return 'UC Browser'
  if (/Brave/i.test(ua)) return 'Brave'
  if (/Vivaldi/i.test(ua)) return 'Vivaldi'
  if (/DuckDuckGo\//i.test(ua)) return 'DuckDuckGo'
  if (/Firefox|FxiOS/i.test(ua)) return 'Firefox'
  if (/CriOS/i.test(ua)) return 'Chrome'
  if (/Chrome/i.test(ua)) return 'Chrome'
  if (/Safari/i.test(ua)) return 'Safari'
  if (/MSIE|Trident/i.test(ua)) return 'IE'
  return 'Other'
}

function parseOS(ua: string | null) {
  if (!ua) return null
  if (/Windows/i.test(ua)) return 'Windows'
  if (/Android/i.test(ua)) return 'Android'
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS'
  if (/Mac OS/i.test(ua)) return 'macOS'
  if (/CrOS/i.test(ua)) return 'ChromeOS'
  if (/Linux/i.test(ua)) return 'Linux'
  return 'Other'
}

// A visit from an app's own browser often carries no referrer, so the page
// reports "direct". The app is the real source: credit it.
const APP_SOURCE: Record<string, string> = {
  'Google app': 'google', 'Facebook app': 'facebook', 'Instagram app': 'instagram',
  'LinkedIn app': 'linkedin', 'TikTok app': 'tiktok', 'Pinterest app': 'pinterest', 'Snapchat app': 'snapchat',
}

// --- Cloudflare ---
// The domain is not on Cloudflare yet (DNS at Namecheap, nginx in front of
// Next). The CF headers below are only believed when the request really came
// from a Cloudflare edge: cf-ray is present AND the connecting address nginx
// saw (X-Real-IP = $remote_addr) is in Cloudflare's published ranges. Without
// the range check anyone could send cf-ipcountry straight to the origin.
// Ranges from https://www.cloudflare.com/ips/ (they change rarely).
const CF_V4 = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
].map((c) => {
  const [ip, bits] = c.split('/')
  return { base: v4ToInt(ip), mask: bits === '0' ? 0 : (~0 << (32 - Number(bits))) >>> 0 }
})
const CF_V6 = /^(2400:cb00|2606:4700|2803:f800|2405:b500|2405:8100|2c0f:f248|2a06:98c[0-7]):/i

function v4ToInt(ip: string) {
  return ip.split('.').reduce((a, o) => ((a << 8) + Number(o)) >>> 0, 0)
}

function isCloudflareIp(ip: string) {
  if (!ip) return false
  const v4 = ip.replace(/^::ffff:/, '')
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v4)) {
    const n = v4ToInt(v4)
    return CF_V4.some(({ base, mask }) => ((n & mask) >>> 0) === ((base & mask) >>> 0))
  }
  return CF_V6.test(ip)
}

// --- Owner exclusion ---
const EXCLUDED_IPS = (process.env.ANALYTICS_EXCLUDE_IPS || '').split(',').map((s) => s.trim()).filter(Boolean)

// An entry ending in '.' or ':' is a prefix, so a home IPv6 /64 such as
// "2603:7083:87f0:580:" covers every device on that network.
function isExcludedIp(ip: string) {
  if (!ip) return false
  return EXCLUDED_IPS.some((e) => (/[.:]$/.test(e) ? ip.startsWith(e) : ip === e))
}

function clean(val: unknown, max: number): string | null {
  return val === null || val === undefined || val === '' ? null : String(val).slice(0, max)
}

// The owner's own browser: drop this event, delete everything that browser
// logged before it was recognised (so past visits leave the numbers too), and
// tell the tracker to stop sending from this browser for good, even later
// from another network. Deleting once per process is enough.
const purgedVisitors = new Set<string>()
async function excludeOwner(visitorId: unknown) {
  const id = clean(visitorId, 64)
  if (id && !purgedVisitors.has(id)) {
    purgedVisitors.add(id)
    try {
      await pool.query(`DELETE FROM ${TABLE} WHERE visitor_id = $1`, [id])
    } catch (err) {
      console.error('[site-analytics] owner purge failed:', (err as Error).message)
    }
  }
  return NextResponse.json({ ok: true, exclude: true })
}

// --- Abuse limits ---
const MAX_BODY_BYTES = 4096
// A real tab sends a pageview per page, a heartbeat every 30s and the odd tap.
// 90 a minute per IP leaves room for a household behind one address.
const RATE_LIMIT = 90
const RATE_WINDOW_MS = 60_000
const g = globalThis as unknown as { __siteAnalyticsRate?: Map<string, { n: number; start: number }>; __siteAnalyticsCleanup?: boolean }
const rate = g.__siteAnalyticsRate || (g.__siteAnalyticsRate = new Map())

function rateLimited(ip: string) {
  const now = Date.now()
  const r = rate.get(ip)
  if (!r || now - r.start > RATE_WINDOW_MS) {
    rate.set(ip, { n: 1, start: now })
    return false
  }
  r.n++
  return r.n > RATE_LIMIT
}

const ok = () => NextResponse.json({ ok: true })

export async function POST(request: Request) {
  try {
    const len = Number(request.headers.get('content-length') || 0)
    if (len > MAX_BODY_BYTES) return NextResponse.json({ ok: false }, { status: 413 })
    const raw = await request.text()
    if (raw.length > MAX_BODY_BYTES) return NextResponse.json({ ok: false }, { status: 413 })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let body: any
    try { body = JSON.parse(raw) } catch { return NextResponse.json({ ok: false }, { status: 400 }) }
    if (!body || typeof body !== 'object') return NextResponse.json({ ok: false }, { status: 400 })

    const {
      eventType, path, referrer,
      utmSource, utmMedium, utmCampaign,
      deviceType, sessionHash, isEntry,
      firstTouch, channel, visitorId, engaged,
    } = body
    let { source } = body

    if (!path && !eventType) return NextResponse.json({ error: 'path or eventType required' }, { status: 400 })

    const h = headers()
    const ua = h.get('user-agent')
    if (isBot(ua)) return ok()

    // nginx sets X-Real-IP to the connecting address, which cannot be forged.
    // The first X-Forwarded-For entry can, so it is only a last resort.
    const peerIp = (h.get('x-real-ip') || '').trim()
    const viaCloudflare = !!h.get('cf-ray') && isCloudflareIp(peerIp)
    const xff = (h.get('x-forwarded-for') || '').split(',').map((s) => s.trim()).filter(Boolean)
    const clientIp = (viaCloudflare && h.get('cf-connecting-ip')?.trim())
      || peerIp
      || xff[xff.length - 1]
      || ''

    if (clientIp && rateLimited(clientIp)) return NextResponse.json({ ok: false }, { status: 429 })

    // Skip the owner: logged in to /bolingo (same check as the admin layout)
    const secret = process.env.ADMIN_SECRET
    const adminToken = cookies().get('admin_token')?.value
    if (secret && adminToken && adminToken === secret) return excludeOwner(visitorId)

    // Skip excluded IPs (owner home/office)
    if (isExcludedIp(clientIp)) return excludeOwner(visitorId)

    // Geo: Cloudflare first, the bundled database only as a fallback.
    //
    // geoip-lite resolves countries reasonably and cities badly, and it is
    // worst on exactly the networks worth identifying (on the sister site it
    // left 659 pageviews in 30 days with no country at all). Until this domain
    // moves to Cloudflare, geoip-lite on the client IP is all there is. Once
    // it does, Cloudflare's answer wins automatically wherever it has one.
    const cfHeader = (name: string) => {
      const v0 = h.get(name)
      if (!v0) return null
      let v = v0.trim()
      // Non-ASCII place names arrive percent-encoded.
      try { v = decodeURIComponent(v) } catch { /* keep the raw value */ }
      // Cloudflare fills these in rather than omitting them when it cannot
      // resolve. XX is unknown, T1 is Tor. Treated as no answer so the
      // fallback gets its turn instead of storing a placeholder as a city.
      if (!v || v === 'XX' || v === 'T1' || v.toLowerCase() === 'unknown') return null
      return v
    }

    let geo: ReturnType<typeof geoip.lookup> = null
    try { geo = clientIp ? geoip.lookup(clientIp.replace(/^::ffff:/, '')) : null } catch { geo = null }
    const country = (viaCloudflare && cfHeader('cf-ipcountry')) || geo?.country || null
    const city = (viaCloudflare && cfHeader('cf-ipcity')) || geo?.city || null
    // cf-region-code ('TN'), not cf-region ('Tennessee'). geoip-lite stores the
    // short code, so the long name would split one place across two values.
    const region = (viaCloudflare && cfHeader('cf-region-code')) || geo?.region || null

    // Which network, not just which place. Set by a Cloudflare Transform Rule
    // from ip.src.asnum (Cloudflare exposes the AS number but not the name;
    // app/lib/analytics/asnNames.ts names the ones we see). Null until the
    // domain is on Cloudflare. 0 means unknown.
    const asnRaw = viaCloudflare ? cfHeader('x-visitor-asn') : null
    const asn = asnRaw && /^\d{1,10}$/.test(asnRaw) && Number(asnRaw) > 0 ? asnRaw : null

    const browser = parseBrowser(ua)
    const os = parseOS(ua)
    if ((!source || source === 'direct') && browser && APP_SOURCE[browser]) source = APP_SOURCE[browser]

    // Heartbeat: update the in-memory realtime store only, no DB write
    if (eventType === 'heartbeat' && sessionHash) {
      const key = clean(sessionHash, 64) as string
      // Distinct pages this session has been seen on, for the live panel's
      // people rule (2+ pages counts). Capped: a page count past a few changes nothing.
      const pages = new Set(activeSessions.get(key)?.pages || [])
      if (path && pages.size < 10) pages.add(String(path).split('?')[0])
      activeSessions.set(key, {
        pages: Array.from(pages),
        path: clean(path, 500),
        country,
        city,
        browser,
        os,
        deviceType: clean(deviceType, 10),
        referrer: clean(referrer, 500),
        source: clean(source, 100),
        channel: clean(channel, 30),
        engaged: engaged === true,
        lastSeen: Date.now(),
      })
      // Stamp the session's latest pageview so time on site is measured
      // (one row update, only for pageviews from the last 6 hours).
      await pool.query(
        `UPDATE ${TABLE} SET last_seen_at = NOW() WHERE id = (
           SELECT id FROM ${TABLE} WHERE session_hash = $1 AND event_type = 'pageview'
             AND created_at > NOW() - INTERVAL '6 hours'
           ORDER BY created_at DESC LIMIT 1)`,
        [key],
      ).catch(() => {})
      return ok()
    }

    // session_end: remove from the realtime store and stamp last_seen_at.
    if (eventType === 'session_end') {
      if (sessionHash) {
        const key = clean(sessionHash, 64) as string
        activeSessions.delete(key)
        // Stamp the session's latest pageview so time on site is measured
        // (one row update, only for pageviews from the last 6 hours).
        await pool.query(
          `UPDATE ${TABLE} SET last_seen_at = NOW() WHERE id = (
             SELECT id FROM ${TABLE} WHERE session_hash = $1 AND event_type = 'pageview'
               AND created_at > NOW() - INTERVAL '6 hours'
             ORDER BY created_at DESC LIMIT 1)`,
          [key],
        ).catch(() => {})
      }
      return ok()
    }

    await pool.query(
      `INSERT INTO ${TABLE} (event_type, path, referrer, utm_source, utm_medium, utm_campaign,
         device_type, session_hash, visitor_id, country, region, city, asn, browser, os,
         is_entry, source, first_touch, channel)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [
        clean(eventType, 30) || 'pageview',
        clean(path, 500),
        clean(referrer, 500),
        clean(utmSource, 100),
        clean(utmMedium, 100),
        clean(utmCampaign, 100),
        clean(deviceType, 10),
        clean(sessionHash, 64),
        clean(visitorId, 64),
        clean(country, 2),
        clean(region, 50),
        clean(city, 100),
        asn,
        clean(browser, 30),
        clean(os, 20),
        isEntry === true,
        clean(source, 100),
        clean(firstTouch, 100),
        clean(channel, 30),
      ],
    )
    return ok()
  } catch (err) {
    console.error('[site-analytics] insert failed:', (err as Error).message)
    return NextResponse.json({ ok: false })
  }
}

// Clean up stale realtime sessions and rate-limit buckets every 60s.
if (!g.__siteAnalyticsCleanup) {
  g.__siteAnalyticsCleanup = true
  setInterval(() => {
    const cutoff = Date.now() - SESSION_TTL_MS
    activeSessions.forEach((s, hash) => { if (s.lastSeen < cutoff) activeSessions.delete(hash) })
    const rateCutoff = Date.now() - RATE_WINDOW_MS
    rate.forEach((r, ip) => { if (r.start < rateCutoff) rate.delete(ip) })
  }, 60_000).unref?.()
}
