'use client'

import { useState } from 'react'
import Link from 'next/link'

export interface SortCol {
  key: string
  label: string
  /** hide below the sm breakpoint to keep phones free of sideways scrolling */
  hideMobile?: boolean
}
export interface SortRow {
  name: string
  href: string
  cells: Record<string, { v: number | null; text: string; className?: string }>
}

// Plain table that sorts by any column when its header is tapped.
export default function SortableStateTable({ cols, rows, caption }: { cols: SortCol[]; rows: SortRow[]; caption: string }) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'name', dir: 1 })
  const sorted = [...rows].sort((a, b) => {
    if (sort.key === 'name') return a.name.localeCompare(b.name) * sort.dir
    const av = a.cells[sort.key]?.v ?? -Infinity, bv = b.cells[sort.key]?.v ?? -Infinity
    return (av - bv) * sort.dir || a.name.localeCompare(b.name)
  })
  const click = (key: string) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'name' ? 1 : -1 }))
  const arrow = (key: string) => (sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : '')
  const aria = (key: string): 'ascending' | 'descending' | 'none' => (sort.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none')
  const th = 'px-1.5 py-3 sm:p-3 font-semibold'
  return (
    <div className="bg-white rounded-xl border border-blue-100 shadow-sm overflow-x-auto">
      <table className="w-full text-[13px] sm:text-sm">
        <caption className="sr-only">{caption}. Tap a column header to sort.</caption>
        <thead className="bg-blue-50 text-gray-700">
          <tr>
            <th className={`${th} text-left`} aria-sort={aria('name')}>
              <button type="button" onClick={() => click('name')} className="hover:text-blue-800">State{arrow('name')}</button>
            </th>
            {cols.map((c) => (
              <th key={c.key} className={`${th} text-right ${c.hideMobile ? 'hidden sm:table-cell' : ''}`} aria-sort={aria(c.key)}>
                <button type="button" onClick={() => click(c.key)} className="hover:text-blue-800 text-right">{c.label}{arrow(c.key)}</button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.name} className="border-t border-blue-50">
              <td className="pl-2.5 pr-1.5 py-2.5 sm:p-3"><Link href={r.href} className="text-blue-800 font-medium hover:underline">{r.name}</Link></td>
              {cols.map((c) => (
                <td key={c.key} className={`px-1.5 py-2.5 sm:p-3 text-right whitespace-nowrap last:pr-2.5 ${c.hideMobile ? 'hidden sm:table-cell' : ''} ${r.cells[c.key]?.className ?? ''}`}>{r.cells[c.key]?.text ?? 'n/a'}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
