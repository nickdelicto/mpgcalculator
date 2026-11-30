import { drillHandler } from '../../../../lib/analytics/drill'

export const dynamic = 'force-dynamic'

// Drill-down for one traffic source ("unknown" matches rows with no source).
export function GET(request: Request) {
  return drillHandler(request, 'source',
    (p, s) => {
      const v = p.get('source')
      if (!v) return null
      return v === 'unknown' ? `(source IS NULL OR source = '')` : `source = ${s.p(v)}`
    },
    (p) => ({ source: p.get('source') }))
}
