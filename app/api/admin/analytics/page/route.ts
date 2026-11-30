import { drillHandler } from '../../../../lib/analytics/drill'

export const dynamic = 'force-dynamic'

// Drill-down for one page path.
export function GET(request: Request) {
  return drillHandler(request, 'page',
    (p, s) => (p.get('path') ? `path = ${s.p(p.get('path'))}` : null),
    (p) => ({ path: p.get('path') }))
}
