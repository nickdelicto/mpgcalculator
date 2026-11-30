import { drillHandler } from '../../../../lib/analytics/drill'

export const dynamic = 'force-dynamic'

// Drill-down for one full referrer URL.
export function GET(request: Request) {
  return drillHandler(request, 'referrer',
    (p, s) => (p.get('referrer') ? `referrer = ${s.p(p.get('referrer'))}` : null),
    (p) => ({ referrer: p.get('referrer') }))
}
