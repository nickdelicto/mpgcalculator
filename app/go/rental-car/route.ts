import { NextRequest, NextResponse } from 'next/server'
import dcCities from '../../../data/road-trips/discovercars-cities.json'

/**
 * GET /go/rental-car?city=Atlanta, GA, USA&c=roadtrip_results
 * Sends the visitor to Discover Cars (RENTAL_CAR_AFFILIATE_URL in .env.local,
 * with our a_aid), on the city's rental page when we know it. A server
 * redirect keeps the affiliate link out of the client bundle, and the tap is
 * recorded by site analytics as a tap with destination /go/rental-car.
 */
export const dynamic = 'force-dynamic'
const CITY_PATHS = (dcCities as { cities: Record<string, string> }).cities

export function GET(req: NextRequest) {
  const base = process.env.RENTAL_CAR_AFFILIATE_URL
  if (!base) return NextResponse.redirect(new URL('/road-trip-cost-calculator', req.url))
  let target = base.replace(/\{route\}/g, encodeURIComponent(req.nextUrl.searchParams.get('c') || 'roadtrip'))
  // "Atlanta, GA, USA" -> "Atlanta|GA"
  const parts = (req.nextUrl.searchParams.get('city') || '').split(',').map((s) => s.trim())
  const path = parts.length >= 2 ? CITY_PATHS[`${parts[0]}|${parts[1].toUpperCase()}`] : undefined
  try {
    const u = new URL(target)
    if (path && /(^|\.)discovercars\.com$/.test(u.hostname)) target = `${u.origin}${path}${u.search}`
  } catch {
    // use the link as given
  }
  const res = NextResponse.redirect(target, 302)
  res.headers.set('X-Robots-Tag', 'noindex, nofollow')
  return res
}
