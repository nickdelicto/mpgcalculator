import { Pool } from 'pg'

// Shared read pool for server components that query the EPA vehicle tables
// directly (vehicle index, model-year hub pages). Kept on globalThis so dev
// hot reloads and the many route bundles share one pool.
const g = globalThis as unknown as { __vehiclePool?: Pool }

export const vehiclePool: Pool =
  g.__vehiclePool ||
  (g.__vehiclePool = new Pool({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_NAME,
    password: process.env.DB_PASSWORD,
    port: parseInt(process.env.DB_PORT || '5432'),
    max: 6,
    idleTimeoutMillis: 30000,
  }))

vehiclePool.on('error', (err) => {
  console.error('Vehicle DB pool error:', err.message)
})
