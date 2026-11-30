import { drillHandler } from '../../../../lib/analytics/drill'

export const dynamic = 'force-dynamic'

// Drill-down for one channel ("Unknown" matches rows with no channel).
export function GET(request: Request) {
  return drillHandler(request, 'channel',
    (p, s) => {
      const v = p.get('channel')
      if (!v) return null
      return v === 'Unknown' ? `(channel IS NULL OR channel = '')` : `channel = ${s.p(v)}`
    },
    (p) => ({ channel: p.get('channel') }))
}
