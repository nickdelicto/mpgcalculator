// In-memory realtime session store, shared across route handlers via
// globalThis (each app router route is its own bundle, so a plain module
// singleton would not be shared). Also survives dev hot reloads.
export const SESSION_TTL_MS = 5 * 60 * 1000

export interface LiveSession {
  pages: string[]
  path: string | null
  country: string | null
  city: string | null
  browser: string | null
  os: string | null
  deviceType: string | null
  referrer: string | null
  source: string | null
  channel: string | null
  engaged: boolean
  lastSeen: number
}

const g = globalThis as unknown as { __siteAnalyticsActiveSessions?: Map<string, LiveSession> }
if (!g.__siteAnalyticsActiveSessions) g.__siteAnalyticsActiveSessions = new Map()

export const activeSessions: Map<string, LiveSession> = g.__siteAnalyticsActiveSessions
