// Server-rendered US tile map (one square per state, roughly in its geographic spot).
// Tiles are links, colored light → dark by value. Small states stay tappable on phones,
// which a true-shape map can't do, and the whole thing is a few KB of inline SVG.

const GRID: Record<string, [number, number]> = {
  AK: [0, 0], ME: [10, 0],
  WI: [5, 1], VT: [9, 1], NH: [10, 1],
  WA: [0, 2], ID: [1, 2], MT: [2, 2], ND: [3, 2], MN: [4, 2], IL: [5, 2], MI: [6, 2], NY: [8, 2], MA: [9, 2],
  OR: [0, 3], NV: [1, 3], WY: [2, 3], SD: [3, 3], IA: [4, 3], IN: [5, 3], OH: [6, 3], PA: [7, 3], NJ: [8, 3], CT: [9, 3], RI: [10, 3],
  CA: [0, 4], UT: [1, 4], CO: [2, 4], NE: [3, 4], MO: [4, 4], KY: [5, 4], WV: [6, 4], VA: [7, 4], MD: [8, 4], DE: [9, 4],
  AZ: [1, 5], NM: [2, 5], KS: [3, 5], AR: [4, 5], TN: [5, 5], NC: [6, 5], SC: [7, 5], DC: [8, 5],
  OK: [3, 6], LA: [4, 6], MS: [5, 6], AL: [6, 6], GA: [7, 6],
  HI: [0, 7], TX: [3, 7], FL: [8, 7],
}

// Sequential single-hue ramp (light = low, dark = high); text flips to white on the dark steps
const RAMP = ['#dbeafe', '#93c5fd', '#60a5fa', '#2563eb', '#1e3a8a']
const INK = ['#1e3a8a', '#1e3a8a', '#0f172a', '#ffffff', '#ffffff']

export interface TileItem {
  ab: string
  name: string
  value: number
  /** short text shown on the tile on wider screens, e.g. "$3.18" */
  short: string
  /** full text for the tooltip / screen readers */
  label: string
  href: string
}

export default function StateTileMap({ items, legendFormat, caption }: { items: TileItem[]; legendFormat: (v: number) => string; caption: string }) {
  const S = 56, G = 4
  // Many states share their EIA region's price, so break on the distinct values
  const vals = Array.from(new Set(items.map((i) => i.value))).sort((a, b) => a - b)
  const breaks = [1, 2, 3, 4].map((k) => vals[Math.min(vals.length - 1, Math.floor((k * vals.length) / 5))])
  const bin = (v: number) => breaks.filter((b) => v >= b).length
  const legend = RAMP.map((c, i) => {
    const inBin = vals.filter((v) => bin(v) === i)
    if (!inBin.length) return null
    const lo = inBin[0], hi = inBin[inBin.length - 1]
    return { c, text: lo === hi ? legendFormat(lo) : `${legendFormat(lo)} to ${legendFormat(hi)}` }
  }).filter((l): l is { c: string; text: string } => l !== null)
  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${11 * (S + G)} ${8 * (S + G)}`} className="w-full h-auto" role="group" aria-label={caption}>
        {items.map((it) => {
          const pos = GRID[it.ab]
          if (!pos) return null
          const b = bin(it.value)
          const x = pos[0] * (S + G), y = pos[1] * (S + G)
          return (
            <a key={it.ab} href={it.href} aria-label={it.label} className="group">
              <title>{it.label}</title>
              <rect x={x} y={y} width={S} height={S} rx={6} fill={RAMP[b]} className="transition-opacity group-hover:opacity-80" stroke="#ffffff" strokeWidth={1} />
              <text x={x + S / 2} y={y + S / 2 + 6} textAnchor="middle" fontSize={18} fontWeight={700} fill={INK[b]} className="sm:hidden">{it.ab}</text>
              <text x={x + S / 2} y={y + 22} textAnchor="middle" fontSize={15} fontWeight={700} fill={INK[b]} className="hidden sm:inline">{it.ab}</text>
              <text x={x + S / 2} y={y + 41} textAnchor="middle" fontSize={12} fill={INK[b]} className="hidden sm:inline">{it.short}</text>
            </a>
          )
        })}
      </svg>
      <figcaption className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
        {legend.map((l) => (
          <span key={l.c} className="inline-flex items-center gap-1.5">
            <span className="inline-block w-3.5 h-3.5 rounded-sm border border-gray-300" style={{ background: l.c }} aria-hidden />
            {l.text}
          </span>
        ))}
      </figcaption>
    </figure>
  )
}
