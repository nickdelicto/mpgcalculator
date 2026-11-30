import { drillHandler } from '../../../../lib/analytics/drill'

export const dynamic = 'force-dynamic'

// Drill-down for one country, or one city within it.
export function GET(request: Request) {
  return drillHandler(request, 'location',
    (p, s) => {
      const country = p.get('country')
      if (!country) return null
      const city = p.get('city')
      return city
        ? `country = ${s.p(country)} AND city = ${s.p(city)}`
        : `country = ${s.p(country)}`
    },
    (p) => ({ country: p.get('country'), city: p.get('city') || null }))
}
