// First-party site analytics table (analytics.site_events).
//
// Lives in its own schema because mpg_user cannot create tables in public but
// can create (and owns) schemas. Safe to run any number of times.
//
// Usage: node scripts/analytics-migrate.mjs
// Reads DB_* from .env.local, falling back to .env.
import pg from 'pg'
import dotenv from 'dotenv'
import fs from 'fs'

for (const f of ['.env.local', '.env']) if (fs.existsSync(f)) dotenv.config({ path: f })

const pool = new pg.Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: parseInt(process.env.DB_PORT || '5432'),
})

const SQL = `
CREATE SCHEMA IF NOT EXISTS analytics;

CREATE TABLE IF NOT EXISTS analytics.site_events (
  id           BIGSERIAL PRIMARY KEY,
  event_type   VARCHAR(30)  NOT NULL DEFAULT 'pageview',
  path         VARCHAR(500),
  referrer     VARCHAR(500),
  utm_source   VARCHAR(100),
  utm_medium   VARCHAR(100),
  utm_campaign VARCHAR(100),
  device_type  VARCHAR(10),
  session_hash VARCHAR(64),
  visitor_id   VARCHAR(64),
  country      VARCHAR(2),
  region       VARCHAR(50),
  city         VARCHAR(100),
  -- Which network the visit came from (AS number). Filled from a Cloudflare
  -- Transform Rule header (x-visitor-asn) once the domain is on Cloudflare;
  -- null until then. BIGINT because 32-bit ASNs overflow INTEGER.
  asn          BIGINT,
  browser      VARCHAR(30),
  os           VARCHAR(20),
  is_entry     BOOLEAN NOT NULL DEFAULT FALSE,
  source       VARCHAR(100),
  first_touch  VARCHAR(100),
  channel      VARCHAR(30),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Time on site: heartbeats (every 30s while the tab is visible) stamp the
-- session's latest pageview, so a one-page visit spent using a calculator
-- is measured instead of counting as 0 seconds.
ALTER TABLE analytics.site_events ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS site_events_created_at_idx ON analytics.site_events (created_at);
CREATE INDEX IF NOT EXISTS site_events_event_type_idx ON analytics.site_events (event_type);
CREATE INDEX IF NOT EXISTS site_events_path_idx ON analytics.site_events (path);
CREATE INDEX IF NOT EXISTS site_events_country_idx ON analytics.site_events (country);
CREATE INDEX IF NOT EXISTS site_events_city_idx ON analytics.site_events (city);
CREATE INDEX IF NOT EXISTS site_events_asn_idx ON analytics.site_events (asn);
CREATE INDEX IF NOT EXISTS site_events_session_created_idx ON analytics.site_events (session_hash, created_at);
CREATE INDEX IF NOT EXISTS site_events_source_idx ON analytics.site_events (source);
CREATE INDEX IF NOT EXISTS site_events_channel_idx ON analytics.site_events (channel);
CREATE INDEX IF NOT EXISTS site_events_visitor_idx ON analytics.site_events (visitor_id);
`

try {
  await pool.query(SQL)
  const { rows } = await pool.query('SELECT COUNT(*)::int AS n FROM analytics.site_events')
  console.log(`analytics.site_events ready (${rows[0].n} rows)`)
} catch (err) {
  console.error('Migration failed:', err.message)
  process.exitCode = 1
} finally {
  await pool.end()
}
