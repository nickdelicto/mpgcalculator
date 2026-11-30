import { Pool } from 'pg'

// One pool for the site analytics tables (analytics.site_events, created by
// scripts/analytics-migrate.mjs). Kept on globalThis so dev hot reloads and
// the many route bundles share it instead of each opening their own.
const g = globalThis as unknown as { __siteAnalyticsPool?: Pool }

export const pool: Pool = g.__siteAnalyticsPool || (g.__siteAnalyticsPool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: parseInt(process.env.DB_PORT || '5432'),
  max: 6,
  idleTimeoutMillis: 30000,
}))

export const TABLE = 'analytics.site_events'

// One person = one browser. visitor_id lives in localStorage and survives
// sessions; session_hash is the fallback when storage was blocked.
export const PERSON = 'COALESCE(visitor_id, session_hash)'
