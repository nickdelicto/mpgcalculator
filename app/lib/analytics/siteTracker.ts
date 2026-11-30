// Lightweight first-party site analytics tracker. No cookies, no PII.
// Posts pageviews, heartbeats, one 'engaged' event per session and taps to
// /api/analytics/site-event. Ported from the sister site (RN Jobs Remote).
//
// Storage: sessionStorage holds the session id (gone when the tab closes),
// localStorage holds a random visitor id and the first/last traffic source.

const SESSION_KEY = 'mpg_session'
const SESSION_START_KEY = 'mpg_session_start'
const ENTRY_KEY = 'mpg_entry_sent'
const FIRST_TOUCH_KEY = 'mpg_first_touch'
const LAST_SOURCE_KEY = 'mpg_last_source'
const LAST_MEDIUM_KEY = 'mpg_last_medium'
const LAST_SOURCE_TIME_KEY = 'mpg_last_source_time'
const VISITOR_ID_KEY = 'mpg_visitor_id'
// Set to '1' to stop this browser from being counted. The server also sets it
// when it recognises the site owner (admin login cookie or excluded IP).
export const OPT_OUT_KEY = 'mpg_no_track'
const ENGAGED_KEY = 'mpg_engaged'
const ATTRIBUTION_WINDOW_DAYS = 90

const ENDPOINT = '/api/analytics/site-event'

type Payload = Record<string, unknown>

function isBrowser() {
  return typeof window !== 'undefined'
}

// Storage can throw (private mode, blocked site data). Analytics must never
// break the page, so every access goes through these.
function sGet(key: string): string | null {
  try { return sessionStorage.getItem(key) } catch { return null }
}
function sSet(key: string, val: string) {
  try { sessionStorage.setItem(key, val) } catch { /* ignore */ }
}
function lGet(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function lSet(key: string, val: string) {
  try { localStorage.setItem(key, val) } catch { /* ignore */ }
}

function randomId() {
  return (typeof crypto !== 'undefined' && crypto.randomUUID)
    ? crypto.randomUUID()
    : (Math.random().toString(36).slice(2) + Date.now().toString(36))
}

let memSession: string | null = null
function getSessionHash() {
  let hash = sGet(SESSION_KEY) || memSession
  if (!hash) {
    hash = Math.random().toString(36).slice(2) + Date.now().toString(36)
    sSet(SESSION_KEY, hash)
    sSet(SESSION_START_KEY, String(Date.now()))
  }
  memSession = hash
  return hash
}

let memVisitor: string | null = null
function getVisitorId() {
  let id = lGet(VISITOR_ID_KEY) || memVisitor
  if (!id) {
    id = randomId()
    lSet(VISITOR_ID_KEY, id)
  }
  memVisitor = id
  return id
}

function getDeviceType() {
  const w = window.innerWidth
  if (w < 768) return 'mobile'
  if (w < 1024) return 'tablet'
  return 'desktop'
}

function getUtmParams() {
  const params = new URLSearchParams(window.location.search)
  return {
    utmSource: params.get('utm_source') || null,
    utmMedium: params.get('utm_medium') || null,
    utmCampaign: params.get('utm_campaign') || null,
    ref: params.get('ref') || null,
  }
}

const SEARCH_ENGINES = new Set(['google', 'bing', 'duckduckgo', 'yahoo', 'ecosia', 'brave', 'baidu', 'yandex'])
const SOCIAL_NETWORKS = new Set([
  'reddit', 'twitter', 'facebook', 'instagram', 'linkedin', 'youtube', 'tiktok', 'pinterest',
  'threads', 'discord', 'slack', 'hackernews', 'producthunt', 'medium', 'substack',
])

// utm_medium is only on the landing URL. Remember it with the source, so the
// pages a visitor clicks to next keep the same channel.
function resolveMedium(source: string | null) {
  const { utmMedium } = getUtmParams()
  if (utmMedium) {
    lSet(LAST_MEDIUM_KEY, `${source || ''}|${utmMedium}`)
    return utmMedium
  }
  const [s, m] = (lGet(LAST_MEDIUM_KEY) || '').split('|')
  if (m && source && s === source) return m
  return utmMedium
}

function resolveChannel(source: string | null) {
  const medium = (resolveMedium(source) || '').toLowerCase()
  if (medium === 'cpc' || medium === 'ppc' || medium === 'paid' || medium === 'paidsearch') return 'Paid Search'
  if (medium === 'email') return 'Email'
  if (medium === 'display' || medium === 'banner' || medium === 'cpm') return 'Display'
  if (medium === 'social' || medium === 'social-media') return 'Social'
  if (medium === 'affiliate') return 'Affiliate'
  if (!source || source === 'direct') return 'Direct'
  if (SEARCH_ENGINES.has(source)) return 'Organic Search'
  if (SOCIAL_NETWORKS.has(source)) return 'Social'
  return 'Referral'
}

const SOURCE_MAP: Record<string, string> = {
  'reddit.com': 'reddit', 'old.reddit.com': 'reddit', 'com.reddit.frontpage': 'reddit',
  'google.com': 'google', 'google.co.uk': 'google', 'google.ca': 'google', 'google.com.au': 'google',
  'bing.com': 'bing', 'cn.bing.com': 'bing', 'duckduckgo.com': 'duckduckgo',
  'search.yahoo.com': 'yahoo', 'yahoo.com': 'yahoo', 'ecosia.org': 'ecosia', 'search.brave.com': 'brave',
  'linkedin.com': 'linkedin', 'lnkd.in': 'linkedin',
  'facebook.com': 'facebook', 'fb.com': 'facebook', 'l.facebook.com': 'facebook',
  'twitter.com': 'twitter', 'x.com': 'twitter', 't.co': 'twitter',
  'instagram.com': 'instagram', 'l.instagram.com': 'instagram',
  'youtube.com': 'youtube', 'youtu.be': 'youtube',
  'pinterest.com': 'pinterest', 'pin.it': 'pinterest',
  'news.ycombinator.com': 'hackernews', 'producthunt.com': 'producthunt',
  'tiktok.com': 'tiktok', 'threads.net': 'threads',
  'discord.com': 'discord', 'slack.com': 'slack',
  'github.com': 'github', 'medium.com': 'medium', 'substack.com': 'substack',
  'chatgpt.com': 'chatgpt', 'chat.openai.com': 'chatgpt', 'perplexity.ai': 'perplexity',
  'baidu.com': 'baidu', 'yandex.ru': 'yandex',
}

function sourceFromReferrer(referrer: string | null) {
  if (!referrer) return null
  try {
    const host = new URL(referrer).hostname.replace(/^www\./, '').replace(/^m\./, '')
    // Sign-in hands the user back to us: not a traffic source.
    if (host === 'accounts.google.com') return null
    if (SOURCE_MAP[host]) return SOURCE_MAP[host]
    for (const [domain, label] of Object.entries(SOURCE_MAP)) {
      if (host.endsWith('.' + domain) || host === domain) return label
    }
    if (/^google\./.test(host)) return 'google'
    if (/^bing\./.test(host)) return 'bing'
    return host
  } catch {
    return null
  }
}

function sameSite(host: string) {
  const strip = (h: string) => h.replace(/^www\./, '')
  return strip(host) === strip(window.location.hostname)
}

function resolveSource() {
  const { utmSource, ref } = getUtmParams()
  const referrer = document.referrer || null

  let currentSource: string | null = utmSource || ref || sourceFromReferrer(referrer) || null

  // Filter self-referrals (www and bare domain count as the same site)
  if (currentSource && referrer && !utmSource && !ref) {
    try {
      if (sameSite(new URL(referrer).hostname)) currentSource = null
    } catch { /* ignore */ }
  }

  if (currentSource) {
    lSet(LAST_SOURCE_KEY, currentSource)
    lSet(LAST_SOURCE_TIME_KEY, String(Date.now()))
    if (!lGet(FIRST_TOUCH_KEY)) lSet(FIRST_TOUCH_KEY, currentSource)
    return currentSource
  }

  // Direct visit: fall back to last known source within attribution window
  const lastSource = lGet(LAST_SOURCE_KEY)
  const lastTime = parseInt(lGet(LAST_SOURCE_TIME_KEY) || '0')
  const windowMs = ATTRIBUTION_WINDOW_DAYS * 24 * 60 * 60 * 1000
  if (lastSource && (Date.now() - lastTime) < windowMs) return lastSource

  if (!lGet(FIRST_TOUCH_KEY)) lSet(FIRST_TOUCH_KEY, 'direct')
  return 'direct'
}

function checkIsEntry() {
  if (!sGet(ENTRY_KEY)) {
    sSet(ENTRY_KEY, '1')
    return true
  }
  return false
}

export function isOptedOut() {
  return lGet(OPT_OUT_KEY) === '1'
}

/** Stop counting this browser (the admin dashboard calls this). */
export function optOut() {
  lSet(OPT_OUT_KEY, '1')
  stopHeartbeat()
  stopEngagementWatch()
}

function send(payload: Payload) {
  if (isOptedOut()) return
  const body = JSON.stringify({ ...payload, visitorId: getVisitorId() })
  if (navigator.sendBeacon) {
    try {
      if (navigator.sendBeacon(ENDPOINT, new Blob([body], { type: 'application/json' }))) return
    } catch { /* fall through to fetch */ }
  }
  fetch(ENDPOINT, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
  }).catch(() => {})
}

// Pageviews go by fetch so the reply can be read: the server answers
// { exclude: true } for the site owner (admin login or home IP), and this
// browser then stops tracking itself for good.
function sendPageview(payload: Payload) {
  if (isOptedOut()) return
  fetch(ENDPOINT, {
    method: 'POST',
    body: JSON.stringify({ ...payload, visitorId: getVisitorId() }),
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
  })
    .then((r) => r.json())
    .then((j) => { if (j && j.exclude) optOut() })
    .catch(() => {})
}

/**
 * A named event (for example 'report_email'). `placement` says where it
 * happened and is stored in the path column.
 */
export function trackSiteEvent(eventType: string, placement?: string) {
  if (!isBrowser()) return
  try {
    const source = resolveSource()
    send({
      eventType,
      path: placement || window.location.pathname,
      source,
      channel: resolveChannel(source),
      deviceType: getDeviceType(),
      sessionHash: getSessionHash(),
    })
  } catch { /* analytics must never break the page */ }
}

export function trackPageview(path?: string) {
  if (!isBrowser()) return
  try {
    const isEntry = checkIsEntry()
    const source = resolveSource()
    const channel = resolveChannel(source)
    const { utmSource, utmMedium, utmCampaign } = getUtmParams()
    sendPageview({
      eventType: 'pageview',
      path: path || window.location.pathname,
      referrer: document.referrer || null,
      source,
      channel,
      firstTouch: lGet(FIRST_TOUCH_KEY) || null,
      deviceType: getDeviceType(),
      sessionHash: getSessionHash(),
      isEntry,
      utmSource,
      utmMedium,
      utmCampaign,
    })
  } catch { /* never break the page */ }
}

// --- Engagement: tells people from bots ---
// Sent once per session on the first scroll, tap, click or key press. Most bot
// traffic is headless browsers that run our script, load one page and leave
// without ever interacting, so the admin dashboard counts a visitor as a
// person only once this has fired (app/lib/analytics/humanFilter.ts).
function isEngaged() {
  return sGet(ENGAGED_KEY) === '1'
}

const ENGAGE_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'scroll']
let engageStartY = 0

function onEngage(e: Event) {
  // A scroll only counts once the page has actually moved, so a page that
  // restores its scroll position on load does not count as a person.
  if (e.type === 'scroll' && Math.abs(window.scrollY - engageStartY) < 40) return
  stopEngagementWatch()
  if (isEngaged() || isOptedOut()) return
  sSet(ENGAGED_KEY, '1')
  const source = resolveSource()
  send({
    eventType: 'engaged',
    path: window.location.pathname,
    source,
    channel: resolveChannel(source),
    deviceType: getDeviceType(),
    sessionHash: getSessionHash(),
  })
  sendHeartbeat()
}

function startEngagementWatch() {
  if (isEngaged()) return
  engageStartY = window.scrollY
  ENGAGE_EVENTS.forEach((t) => window.addEventListener(t, onEngage, { passive: true, capture: true }))
}

function stopEngagementWatch() {
  if (!isBrowser()) return
  ENGAGE_EVENTS.forEach((t) => window.removeEventListener(t, onEngage, { capture: true }))
}

// --- Heartbeat (keeps the realtime widget honest) ---
let heartbeatInterval: ReturnType<typeof setInterval> | null = null

function sendHeartbeat() {
  if (!isBrowser()) return
  const source = resolveSource()
  send({
    eventType: 'heartbeat',
    path: window.location.pathname,
    deviceType: getDeviceType(),
    sessionHash: getSessionHash(),
    referrer: document.referrer || null,
    source,
    channel: resolveChannel(source),
    engaged: isEngaged(),
  })
}

function startHeartbeat() {
  if (!isBrowser() || heartbeatInterval || isOptedOut()) return
  sendHeartbeat()
  heartbeatInterval = setInterval(sendHeartbeat, 30_000)
}

function stopHeartbeat() {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval)
    heartbeatInterval = null
  }
}

/**
 * Every tap on a link or button, site-wide, recorded as eventType "tap" with
 * path "{area}:{label}>{destination}", e.g. "header:Road Trip Calculator>/road-trip-cost-calculator".
 * Area comes from the nearest data-track-area attribute, else header / footer / dialog / page.
 * Only the element's visible label is read, never anything typed.
 */
function tapArea(el: Element) {
  const tagged = el.closest('[data-track-area]')
  if (tagged) return tagged.getAttribute('data-track-area')
  if (el.closest('[role="dialog"], [aria-modal="true"]')) return 'dialog'
  if (el.closest('header')) return 'header'
  if (el.closest('footer')) return 'footer'
  return 'page'
}

function startTapTracking() {
  document.addEventListener('click', (e) => {
    try {
      const target = e.target as Element | null
      const el = target && target.closest && target.closest('a, button, [role="button"], [role="menuitem"], summary')
      if (!el || el.closest('[data-no-track]')) return
      if (el.matches('input, textarea, select')) return
      const label = (el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.getAttribute('title') || '')
        .replace(/\s+/g, ' ').replace(/[\s›»→←‹«]+$/, '').trim().slice(0, 60) || el.tagName.toLowerCase()
      let dest = ''
      const href = el.getAttribute('href')
      if (href) {
        try {
          const u = new URL(href, window.location.href)
          dest = u.origin === window.location.origin ? u.pathname + u.search : u.hostname
        } catch { dest = href.slice(0, 80) }
      }
      trackSiteEvent('tap', `${tapArea(el)}:${label}${dest ? `>${dest}` : ''}`.slice(0, 300))
    } catch { /* never break a click */ }
  }, { capture: true, passive: true })
}

let initialized = false
export function initSiteTracker() {
  if (!isBrowser() || initialized || isOptedOut()) return
  initialized = true

  startEngagementWatch()
  startTapTracking()

  // Initial heartbeat once page is interactive
  if (document.readyState === 'complete') {
    startHeartbeat()
  } else {
    window.addEventListener('load', startHeartbeat, { once: true })
  }

  // Pause heartbeat when tab hidden, resume when visible
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stopHeartbeat()
    else startHeartbeat()
  })

  // Notify server on unload so realtime count stays accurate
  window.addEventListener('pagehide', () => {
    send({ eventType: 'session_end', sessionHash: getSessionHash() })
  })
}
