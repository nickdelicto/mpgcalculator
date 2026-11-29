#!/usr/bin/env node
/**
 * SEO check-in reports for mpgcalculator.net, emailed in plain English.
 *
 *   node scripts/seo-checkin.mjs google      # Google Search Console: indexing + traffic
 *   node scripts/seo-checkin.mjs bing        # Bing: clicks, target search positions
 *   node scripts/seo-checkin.mjs christmas   # Christmas report + gas alert sign-ups
 *   node scripts/seo-checkin.mjs baseline    # save today's numbers as the starting point (no email)
 *   add --dry-run to print the email instead of sending it
 *   add --only-year=2026 to skip silently in other years (cron lines repeat yearly)
 *
 * Needs on the server: ~/.config/mpgcalculator/gsc-service-account.json, and in .env.local:
 * BING_WEBMASTER_API_KEY, BREVO_API_KEY, ALERT_EMAIL, DB_* (for sign-up counts).
 * State (baseline + last results) lives in ~/.config/mpgcalculator/seo-checkin-state.json.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { createSign } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SITE = 'https://mpgcalculator.net'
const CONF = join(homedir(), '.config', 'mpgcalculator')
const STATE_FILE = join(CONF, 'seo-checkin-state.json')
const args = process.argv.slice(2)
const mode = args.find((a) => !a.startsWith('--')) || 'google'
const dryRun = args.includes('--dry-run')
const onlyYear = (args.find((a) => a.startsWith('--only-year=')) || '').split('=')[1]
if (onlyYear && String(new Date().getUTCFullYear()) !== onlyYear) process.exit(0)

// ---------- env ----------
const env = {}
for (const f of ['.env', '.env.local']) {
  const p = join(ROOT, f)
  if (!existsSync(p)) continue
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/)
    if (m) env[m[1]] = m[2].trim().replace(/^"|"$/g, '')
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const fmt = (n) => Math.round(n).toLocaleString('en-US')
const pct = (now, before) => (before > 0 ? Math.round(((now - before) / before) * 100) : null)
const ymd = (d) => d.toISOString().slice(0, 10)
const daysAgo = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - n); return d }
const state = existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : { baseline: null, last: {} }

async function retry(fn, tries = 4) {
  for (let t = 1; ; t++) {
    try { return await fn() } catch (e) { if (t >= tries) throw e; await sleep(2000 * t) }
  }
}

// ---------- Google Search Console ----------
const gscKey = JSON.parse(readFileSync(join(CONF, 'gsc-service-account.json'), 'utf8'))
let gscToken = null
async function gsc(method, path, body) {
  if (!gscToken) {
    const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
    const now = Math.floor(Date.now() / 1000)
    const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: gscKey.client_email, scope: 'https://www.googleapis.com/auth/webmasters', aud: gscKey.token_uri, iat: now, exp: now + 3600 })}`
    const sig = createSign('RSA-SHA256').update(unsigned).sign(gscKey.private_key, 'base64url')
    const r = await fetch(gscKey.token_uri, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }) })
    gscToken = (await r.json()).access_token
    if (!gscToken) throw new Error('Search Console login failed')
  }
  const base = path.startsWith('/v1/') ? 'https://searchconsole.googleapis.com' : 'https://www.googleapis.com'
  return retry(async () => {
    const r = await fetch(base + path, { method, headers: { Authorization: `Bearer ${gscToken}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(30000) })
    if (!r.ok) throw new Error(`GSC ${path} HTTP ${r.status}`)
    return r.status === 204 ? {} : r.json()
  })
}
const SC = 'sc-domain%3Ampgcalculator.net'
async function gscPages(startDate, endDate) {
  const d = await gsc('POST', `/webmasters/v3/sites/${SC}/searchAnalytics/query`, { startDate, endDate, dimensions: ['page'], rowLimit: 25000 })
  return d.rows || []
}

// The pages built in Nov 2026 (route costs, state gas prices, airport guides, reports, tools)
const STATE_SLUGS = 'alabama alaska arizona arkansas california colorado connecticut delaware district-of-columbia florida georgia hawaii idaho illinois indiana iowa kansas kentucky louisiana maine maryland massachusetts michigan minnesota mississippi missouri montana nebraska nevada new-hampshire new-jersey new-mexico new-york north-carolina north-dakota ohio oklahoma oregon pennsylvania rhode-island south-carolina south-dakota tennessee texas utah vermont virginia washington west-virginia wisconsin wyoming'.split(' ')
const AIRPORT_SLUGS = ['denver-airport', 'orlando-airport', 'las-vegas-airport', 'phoenix-airport', 'salt-lake-city-airport', 'miami-airport']
function newPages() {
  const routes = JSON.parse(readFileSync(join(ROOT, 'data/road-trips/routes.json'), 'utf8')).routes.map((r) => `/road-trip-cost/${r.slug}`)
  return [
    '/road-trip-cost', '/road-trip-cost/holiday-2026', '/road-trip-cost/christmas-2026', '/gas-prices', '/gas-price-alerts',
    '/ev-charging-cost-calculator', '/car-rental-road-trips',
    ...routes, ...STATE_SLUGS.map((s) => `/gas-prices/${s}`), ...AIRPORT_SLUGS.map((s) => `/car-rental-road-trips/${s}`),
  ]
}
const sectionOf = (path) =>
  path.startsWith('/road-trip-cost/christmas') || path.startsWith('/road-trip-cost/holiday') ? 'holiday reports'
    : path.startsWith('/road-trip-cost/') ? 'route pages' : path.startsWith('/gas-prices') ? 'state gas pages'
    : path.startsWith('/car-rental-road-trips') ? 'airport guides' : path.startsWith('/vehicles') ? 'car pages'
    : path === '/' ? 'homepage' : path.startsWith('/road-trip-cost-calculator') ? 'road trip calculator' : 'other pages'

async function inspect(path) {
  try {
    const d = await gsc('POST', '/v1/urlInspection/index:inspect', { inspectionUrl: SITE + (path === '/' ? '/' : path), siteUrl: 'sc-domain:mpgcalculator.net' })
    return d.inspectionResult?.indexStatusResult?.coverageState || 'unknown'
  } catch { return 'unknown' }
}

async function googleData({ inspectAll = true } = {}) {
  const end = ymd(daysAgo(3)), start = ymd(daysAgo(30))
  const rows = await gscPages(start, end)
  const total = rows.reduce((t, r) => ({ clicks: t.clicks + r.clicks, impressions: t.impressions + r.impressions }), { clicks: 0, impressions: 0 })
  const bySection = {}
  for (const r of rows) {
    const s = sectionOf(new URL(r.keys[0]).pathname)
    bySection[s] = bySection[s] || { impressions: 0, clicks: 0, pages: 0 }
    bySection[s].impressions += r.impressions; bySection[s].clicks += r.clicks; bySection[s].pages++
  }
  const pages = newPages()
  const newSet = new Set(pages)
  const bestNew = rows.filter((r) => newSet.has(new URL(r.keys[0]).pathname)).sort((a, b) => b.impressions - a.impressions)[0] || null
  let indexed = null, notIndexedSample = []
  if (inspectAll) {
    // 6 at a time keeps us well under Google's 600 inspections/minute limit
    indexed = 0
    const queue = [...pages]
    const worker = async () => {
      for (let p = queue.shift(); p; p = queue.shift()) {
        const cov = await inspect(p)
        if (/indexed/i.test(cov) && !/not indexed/i.test(cov)) indexed++
        else if (notIndexedSample.length < 4) notIndexedSample.push(`${p} (${cov})`)
      }
    }
    await Promise.all(Array.from({ length: 6 }, worker))
  }
  const sm = await gsc('GET', `/webmasters/v3/sites/${SC}/sitemaps/https%3A%2F%2Fmpgcalculator.net%2Fsitemap.xml`).catch(() => ({}))
  return { window: `${start} to ${end}`, total, bySection, newPageCount: pages.length, indexed, notIndexedSample, bestNew: bestNew ? { path: new URL(bestNew.keys[0]).pathname, impressions: bestNew.impressions, clicks: bestNew.clicks } : null, sitemap: { submitted: sm.contents?.[0]?.submitted, lastDownloaded: (sm.lastDownloaded || '').slice(0, 10), errors: Number(sm.errors || 0) } }
}

// ---------- Bing ----------
const BING_TARGETS = ['gas calculator', 'road trip planner', 'trip planner', 'gas mileage calculator', 'fuel cost calculator', 'how to calculate miles per gallon', 'mpg calculator', 'gas calculator road trip', 'road trip cost calculator', 'fuel efficiency comparison', 'ev charging cost calculator', 'cost to charge electric car', 'denver airport car rental', 'las vegas to grand canyon']
async function bing(method, params = {}) {
  const qs = new URLSearchParams({ apikey: env.BING_WEBMASTER_API_KEY, siteUrl: `${SITE}/`, ...params })
  return retry(async () => {
    const r = await fetch(`https://ssl.bing.com/webmaster/api.svc/json/${method}?${qs}`, { signal: AbortSignal.timeout(60000) })
    if (!r.ok) throw new Error(`Bing ${method} HTTP ${r.status}`)
    return (await r.json()).d || []
  })
}
const bingDate = (s) => Number((String(s).match(/\d+/) || [0])[0])
async function bingData() {
  const rows = await bing('GetQueryStats')
  const now = Date.now(), day = 86_400_000
  const win = (from, to) => rows.filter((r) => { const t = bingDate(r.Date); return t >= now - from * day && t < now - to * day })
  const sum = (rs) => rs.reduce((t, r) => ({ clicks: t.clicks + r.Clicks, impressions: t.impressions + r.Impressions }), { clicks: 0, impressions: 0 })
  const recent = win(30, 0), prior = win(60, 30)
  const targets = {}
  for (const q of BING_TARGETS) {
    const rs = recent.filter((r) => r.Query.toLowerCase() === q)
    const imp = rs.reduce((t, r) => t + r.Impressions, 0)
    targets[q] = { impressions: imp, clicks: rs.reduce((t, r) => t + r.Clicks, 0), position: imp ? rs.reduce((t, r) => t + r.AvgImpressionPosition * r.Impressions, 0) / imp : null }
  }
  const pageRows = await bing('GetPageStats').catch(() => [])
  const pages = {}
  for (const r of pageRows.filter((r) => now - bingDate(r.Date) < 30 * day)) {
    const s = sectionOf(new URL(r.Query).pathname)
    pages[s] = pages[s] || { impressions: 0, clicks: 0 }
    pages[s].impressions += r.Impressions; pages[s].clicks += r.Clicks
  }
  return { recent: sum(recent), prior: sum(prior), targets, pages }
}

// ---------- site health + sign-ups ----------
async function health() {
  const paths = ['/', '/road-trip-cost-calculator', '/fuel-savings-calculator', '/gas-prices', '/road-trip-cost/christmas-2026', '/car-rental-road-trips/denver-airport', '/ev-charging-cost-calculator', '/sitemap.xml']
  const bad = []
  for (const p of paths) {
    const code = await fetch(SITE + p, { redirect: 'manual' }).then((r) => r.status).catch(() => 0)
    if (code !== 200) bad.push(`${p} (${code || 'no response'})`)
  }
  return { checked: paths.length, bad }
}
async function signups() {
  try {
    const { default: pg } = await import('pg')
    const pool = new pg.Pool({ user: env.DB_USER, host: env.DB_HOST, database: env.DB_NAME, password: env.DB_PASSWORD, port: Number(env.DB_PORT || 5432), max: 1 })
    const total = (await pool.query(`SELECT count(*)::int AS n FROM gas_alert_subscribers WHERE status = 'active'`)).rows[0].n
    const bySource = (await pool.query(`SELECT COALESCE(source,'unknown') AS s, count(*)::int AS n FROM gas_alert_subscribers WHERE status = 'active' GROUP BY 1 ORDER BY 2 DESC`)).rows
    const unsub = (await pool.query(`SELECT count(*)::int AS n FROM gas_alert_subscribers WHERE status <> 'active'`)).rows[0].n
    await pool.end()
    return { total, bySource, unsub }
  } catch (e) {
    return { total: null, bySource: [], unsub: null, error: e.message }
  }
}

// ---------- email ----------
const NICE = { '✅': 'All good', '👀': 'Worth watching', '⚠️': 'Needs attention' }
async function send({ title, verdict, summary, bullets, todo, details }) {
  const subject = `MPGCalculator ${title}: ${verdict} ${NICE[verdict]}`
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
  const html = `<!doctype html><html><body style="font-family:Arial,sans-serif;color:#111827;max-width:600px;margin:0 auto;padding:16px">
<p style="font-size:18px;margin:0 0 12px"><strong>${verdict} ${NICE[verdict]}.</strong> ${esc(summary)}</p>
<ul style="font-size:15px;line-height:1.5;padding-left:20px">${bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
<p style="font-size:15px;background:#eef4ff;padding:10px 12px;border-radius:8px"><strong>What to do:</strong> ${esc(todo)}</p>
<hr style="border:none;border-top:1px solid #e5e7eb;margin:24px 0 8px">
<p style="font-size:12px;color:#6b7280;margin:0 0 4px">Details (paste into Claude Code if you want more):</p>
<pre style="font-size:11px;color:#6b7280;white-space:pre-wrap">${esc(details.join('\n'))}</pre>
</body></html>`
  const text = `${verdict} ${NICE[verdict]}. ${summary}\n\n${bullets.map((b) => `- ${b}`).join('\n')}\n\nWhat to do: ${todo}\n\nDetails:\n${details.join('\n')}`
  if (dryRun) { console.log(`SUBJECT: ${subject}\n\n${text}`); return }
  if (!env.BREVO_API_KEY || !env.ALERT_EMAIL) throw new Error('BREVO_API_KEY or ALERT_EMAIL missing')
  const r = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST', headers: { 'api-key': env.BREVO_API_KEY, 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { name: 'MPGCalculator Check-in', email: env.BREVO_FROM_EMAIL || 'news@mpgcalculator.net' }, to: [{ email: env.ALERT_EMAIL }], subject, htmlContent: html, textContent: text }),
  })
  if (!r.ok) throw new Error(`Brevo HTTP ${r.status} ${await r.text()}`)
  console.log(`sent: ${subject}`)
}
const signupLine = (s) => s.total === null ? 'Gas alert sign-ups: could not read the database.' : `${s.total} ${s.total === 1 ? 'person has' : 'people have'} signed up for gas alerts${s.unsub ? ` (${s.unsub} unsubscribed)` : ''}.`
const healthLine = (h) => h.bad.length ? `Site problem: ${h.bad.join(', ')} not loading.` : 'All key pages are working.'

// ---------- reports ----------
async function googleReport() {
  const [g, h, s] = [await googleData(), await health(), await signups()]
  const base = state.baseline?.google, last = state.last.google
  const prevIndexed = last?.indexed ?? base?.indexed ?? 0
  const clicksBefore = base?.total.clicks ?? 0, impBefore = base?.total.impressions ?? 0
  const share = g.indexed / g.newPageCount
  let verdict = '👀'
  if (h.bad.length || g.sitemap.errors > 0 || (last && g.indexed < last.indexed - 5)) verdict = '⚠️'
  else if (share >= 0.5 || (clicksBefore > 0 && g.total.clicks >= clicksBefore * 1.2 && g.total.clicks >= 10)) verdict = '✅'
  const summary = verdict === '⚠️'
    ? (h.bad.length ? 'Part of the site is not loading.' : g.sitemap.errors > 0 ? 'Google reported errors reading your sitemap.' : 'Google dropped some of your new pages from its index.')
    : share >= 0.5 ? 'Most of your new pages are now in Google.' : g.indexed > prevIndexed ? 'Google is starting to pick up the new pages, slowly.' : 'Google hasn’t picked up many new pages yet.'
  const bullets = [
    `Google has indexed ${g.indexed} of your ${g.newPageCount} new pages (route costs, state gas prices, airport guides, reports). ${base ? `On ${state.baseline.date} it was ${base.indexed}.` : ''}`.trim(),
    `You showed up in Google searches ${fmt(g.total.impressions)} times in the last 4 weeks${base ? ` (was ${fmt(impBefore)})` : ''} and got ${fmt(g.total.clicks)} clicks${base ? ` (was ${fmt(clicksBefore)})` : ''}.`,
    g.bestNew ? `Best new page: ${g.bestNew.path} appeared in ${fmt(g.bestNew.impressions)} searches (${g.bestNew.clicks} clicks).` : 'None of the new pages has shown up in searches yet.',
    `${healthLine(h)} ${signupLine(s)}`,
  ]
  const todo = verdict === '⚠️'
    ? (h.bad.length ? 'Open Claude Code and say "the site check found pages not loading, please fix".' : 'Open Claude Code and say "the Google check needs attention, please look into it".')
    : 'Nothing yet. New pages usually take 4 to 8 weeks in Google. Next check: Dec 16 (Bing).'
  const details = [
    `Window: ${g.window}`,
    `Sitemap: ${g.sitemap.submitted} submitted, last read ${g.sitemap.lastDownloaded}, ${g.sitemap.errors} errors`,
    `Impressions by section: ${Object.entries(g.bySection).map(([k, v]) => `${k} ${fmt(v.impressions)} (${v.pages} pages, ${v.clicks} clicks)`).join(' · ')}`,
    g.notIndexedSample.length ? `Not indexed yet, e.g.: ${g.notIndexedSample.join(' · ')}` : 'All checked pages indexed',
    `Sign-ups by page: ${s.bySource.map((r) => `${r.s} ${r.n}`).join(' · ') || 'none'}`,
  ]
  state.last.google = { ...g, date: ymd(new Date()) }
  await send({ title: `Google check, ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`, verdict, summary, bullets, todo, details })
}

async function bingReport() {
  const [b, h, s] = [await bingData(), await health(), await signups()]
  const base = state.baseline?.bing
  // Compare with the Nov 2026 baseline (month-over-month swings are mostly seasonal for road-trip traffic)
  const compareClicks = base ? base.recent.clicks : b.prior.clicks
  const compareLabel = base ? `on ${state.baseline.date}` : 'the month before'
  const change = pct(b.recent.clicks, compareClicks)
  const moved = BING_TARGETS.map((q) => ({ q, now: b.targets[q].position, before: base?.targets?.[q]?.position ?? null }))
    .filter((t) => t.now && t.before && t.before - t.now >= 1.5).sort((x, y) => (y.before - y.now) - (x.before - x.now))
  const fell = BING_TARGETS.map((q) => ({ q, now: b.targets[q].position, before: base?.targets?.[q]?.position ?? null }))
    .filter((t) => t.now && t.before && t.now - t.before >= 3)
  let verdict = '👀'
  if (h.bad.length || (change !== null && change <= -25)) verdict = '⚠️'
  else if ((change !== null && change >= 10) || moved.length) verdict = '✅'
  const summary = verdict === '⚠️' ? (h.bad.length ? 'Part of the site is not loading.' : `Bing clicks dropped ${Math.abs(change)}% compared with ${compareLabel}.`)
    : verdict === '✅' ? `Bing traffic is moving the right way${change !== null ? `, clicks ${change >= 0 ? 'up' : 'down'} ${Math.abs(change)}%` : ''}.` : 'Bing is steady, no big moves yet.'
  const bullets = [
    `Bing: ${fmt(b.recent.clicks)} clicks and ${fmt(b.recent.impressions)} appearances in the last 30 days (${compareLabel}: ${fmt(compareClicks)} clicks).`,
    moved.length ? `Climbing: ${moved.slice(0, 3).map((t) => `"${t.q}" now #${t.now.toFixed(0)} (was #${t.before.toFixed(0)})`).join(', ')}.` : 'No target search has climbed noticeably yet.',
    ...(fell.length ? [`Slipping: ${fell.slice(0, 2).map((t) => `"${t.q}" now #${t.now.toFixed(0)} (was #${t.before.toFixed(0)})`).join(', ')}.`] : []),
    'Discover Cars: check your Discover Cars dashboard for clicks and bookings (they don’t share that data with us automatically).',
    `${healthLine(h)} ${signupLine(s)}`,
  ]
  const todo = verdict === '⚠️' ? 'Open Claude Code and say "the Bing check needs attention, please look into it".' : 'Nothing. Next check: Dec 30 (Christmas report and sign-ups).'
  const details = [
    ...BING_TARGETS.map((q) => { const t = b.targets[q]; return `${q}: ${t.impressions} appearances, ${t.clicks} clicks, position ${t.position ? t.position.toFixed(1) : 'n/a'}${base?.targets?.[q]?.position ? ` (was ${base.targets[q].position.toFixed(1)})` : ''}` }),
    `Bing by section (30 days): ${Object.entries(b.pages).map(([k, v]) => `${k} ${fmt(v.impressions)}/${v.clicks}`).join(' · ') || 'no page data'}`,
  ]
  state.last.bing = { ...b, date: ymd(new Date()) }
  await send({ title: `Bing check, ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`, verdict, summary, bullets, todo, details })
}

async function christmasReport() {
  const [h, s] = [await health(), await signups()]
  const end = ymd(daysAgo(3)), start = ymd(daysAgo(40))
  const rows = await gscPages(start, end)
  const pick = (p) => rows.find((r) => new URL(r.keys[0]).pathname === p) || { impressions: 0, clicks: 0 }
  const xm = pick('/road-trip-cost/christmas-2026'), tg = pick('/road-trip-cost/holiday-2026')
  const cov = await inspect('/road-trip-cost/christmas-2026')
  const indexed = /indexed/i.test(cov) && !/not indexed/i.test(cov)
  const bingPages = await bing('GetPageStats').catch(() => [])
  const bx = bingPages.filter((r) => r.Query.includes('/road-trip-cost/christmas-2026')).reduce((t, r) => ({ i: t.i + r.Impressions, c: t.c + r.Clicks }), { i: 0, c: 0 })
  let locked = false
  try { locked = JSON.parse(readFileSync(join(ROOT, 'data/eia-us-weekly.live.json'), 'utf8')).weeks.some(([d]) => d === '2026-12-21') } catch { /* no live file */ }
  let verdict = '👀'
  if (h.bad.length || !indexed) verdict = '⚠️'
  else if (xm.impressions + bx.i >= 100 || (s.total ?? 0) >= 10) verdict = '✅'
  const summary = !indexed ? 'Google still hasn’t indexed the Christmas report.' : h.bad.length ? 'Part of the site is not loading.'
    : verdict === '✅' ? 'The Christmas report and the email list are getting traction.' : 'The Christmas report is live in Google but traffic is small so far.'
  const bullets = [
    `Christmas report: ${fmt(xm.impressions)} Google appearances and ${xm.clicks} clicks, plus ${fmt(bx.i)} Bing appearances and ${bx.c} clicks. Google status: ${cov}.`,
    `Thanksgiving report: ${fmt(tg.impressions)} Google appearances, ${tg.clicks} clicks.`,
    locked ? 'EIA published the Christmas-week gas price, so the report now shows the official Christmas 2026 number.' : 'EIA hasn’t published the Christmas-week price yet, so the report still shows the latest week.',
    signupLine(s),
    healthLine(h),
  ]
  const todo = !indexed ? 'Open Claude Code and say "the Christmas report isn\'t indexed, request indexing in Search Console". Takes you about 2 minutes.'
    : h.bad.length ? 'Open Claude Code and say "the site check found pages not loading, please fix".'
    : 'Nothing. Open Claude Code in early January and ask for the next plan (Memorial Day report, more airports, or what worked best).'
  const details = [`Google window ${start} to ${end}`, `Sign-ups by page: ${s.bySource.map((r) => `${r.s} ${r.n}`).join(' · ') || 'none'}`]
  await send({ title: 'Christmas check, Dec 30', verdict, summary, bullets, todo, details })
}

async function baseline() {
  const g = await googleData()
  const b = await bingData()
  state.baseline = { date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), google: g, bing: b }
  console.log(`baseline saved: Google ${g.indexed}/${g.newPageCount} new pages indexed, ${g.total.impressions} impressions, ${g.total.clicks} clicks; Bing ${b.recent.clicks} clicks / ${b.recent.impressions} impressions (30d)`)
}

try {
  if (mode === 'baseline') await baseline()
  else if (mode === 'google') await googleReport()
  else if (mode === 'bing') await bingReport()
  else if (mode === 'christmas') await christmasReport()
  else throw new Error(`unknown mode ${mode}`)
  if (!dryRun) writeFileSync(STATE_FILE, JSON.stringify(state))
} catch (e) {
  console.error(`seo-checkin ${mode} failed: ${e.message}`)
  // Tell the owner the check itself broke, in plain words
  if (!dryRun && mode !== 'baseline' && env.BREVO_API_KEY && env.ALERT_EMAIL) {
    await send({ title: `${mode} check`, verdict: '⚠️', summary: 'The automatic check could not finish.', bullets: [`Error: ${e.message}`], todo: 'Open Claude Code and say "the SEO check-in failed, please look at it".', details: [] }).catch(() => {})
  }
  process.exit(1)
}
