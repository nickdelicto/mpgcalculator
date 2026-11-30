'use client'

import { useEffect, useRef } from 'react'
import { usePathname } from 'next/navigation'
import { initSiteTracker, trackPageview } from '../lib/analytics/siteTracker'

// First-party, cookieless site analytics (app/lib/analytics/siteTracker.ts).
// The app router has no router events, so a pageview is sent whenever the
// pathname changes, including the first render. Query-string-only changes
// (calculator inputs) are not new pageviews.
//
// Skipped: /bolingo (admin) and /embed/* (iframes on other people's sites,
// counted separately by /api/tracking for the embed dashboard).
function skip(path: string) {
  return path.startsWith('/bolingo') || path.startsWith('/embed')
}

export default function SiteAnalytics() {
  const pathname = usePathname()
  const last = useRef<string | null>(null)

  useEffect(() => {
    if (!pathname || skip(pathname)) return
    if (last.current === pathname) return // React strict mode runs effects twice in dev
    last.current = pathname
    initSiteTracker()
    trackPageview(pathname)
  }, [pathname])

  return null
}
