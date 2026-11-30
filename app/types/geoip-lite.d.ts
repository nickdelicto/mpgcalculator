// Minimal types for geoip-lite (used by app/api/analytics/site-event/route.ts).
declare module 'geoip-lite' {
  interface Lookup {
    range: [number, number] | string
    country: string
    region: string
    eu: '0' | '1'
    timezone: string
    city: string
    ll: [number, number]
    metro: number
    area: number
  }
  const geoip: { lookup(ip: string): Lookup | null }
  export default geoip
}
