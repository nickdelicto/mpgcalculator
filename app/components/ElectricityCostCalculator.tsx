'use client'

import { useMemo, useState } from 'react'

export interface ElecState {
  ab: string
  name: string
  /** latest monthly EIA residential price, cents per kWh */
  cents: number
  /** average monthly residential use, kWh (EIA-861 annual) */
  kwh: number
  /** average monthly residential bill, dollars (EIA-861 annual) */
  bill: number
}

// Typical running watts. Fridges cycle on and off, so their figure is an average draw.
const PRESETS: { label: string; watts: number; hours: number }[] = [
  { label: 'Space heater', watts: 1500, hours: 6 },
  { label: 'Window air conditioner', watts: 900, hours: 8 },
  { label: 'Central air conditioner (3 ton)', watts: 3500, hours: 8 },
  { label: 'Refrigerator (average draw)', watts: 60, hours: 24 },
  { label: 'Chest freezer (average draw)', watts: 40, hours: 24 },
  { label: 'Electric clothes dryer', watts: 3000, hours: 1 },
  { label: 'Electric water heater', watts: 4500, hours: 3 },
  { label: 'Dishwasher', watts: 1500, hours: 1 },
  { label: 'Microwave', watts: 1100, hours: 0.25 },
  { label: 'Electric oven', watts: 2400, hours: 1 },
  { label: 'TV (55 inch LED)', watts: 80, hours: 5 },
  { label: 'Gaming PC', watts: 400, hours: 4 },
  { label: 'Laptop', watts: 50, hours: 8 },
  { label: 'Game console', watts: 150, hours: 3 },
  { label: 'LED light bulb', watts: 9, hours: 6 },
  { label: 'Ceiling fan', watts: 50, hours: 8 },
  { label: 'Dehumidifier', watts: 500, hours: 12 },
  { label: 'Pool pump', watts: 1500, hours: 8 },
  { label: 'Hair dryer', watts: 1500, hours: 0.25 },
  { label: 'EV charger (Level 2)', watts: 7200, hours: 2 },
]

interface Row { id: number; label: string; watts: string; hours: string; days: string; qty: string }

const money = (n: number) => (n >= 100 ? `$${Math.round(n).toLocaleString('en-US')}` : `$${n.toFixed(2)}`)
const num = (s: string) => {
  const v = parseFloat(s)
  return Number.isFinite(v) && v > 0 ? v : 0
}
const kwhFmt = (n: number) => (n >= 100 ? Math.round(n).toLocaleString('en-US') : n >= 10 ? n.toFixed(1) : n.toFixed(2))

export default function ElectricityCostCalculator({ states, us, period, billYear }: { states: ElecState[]; us: ElecState; period: string; billYear: number }) {
  const [stateAb, setStateAb] = useState('US')
  const st = stateAb === 'US' ? us : states.find((s) => s.ab === stateAb) ?? us
  const [rate, setRate] = useState(us.cents.toFixed(2))
  const [rows, setRows] = useState<Row[]>([{ id: 1, label: 'Space heater', watts: '1500', hours: '6', days: '30', qty: '1' }])
  const [nextId, setNextId] = useState(2)
  const [monthlyKwh, setMonthlyKwh] = useState(String(Math.round(us.kwh)))

  const pickState = (ab: string) => {
    setStateAb(ab)
    const s = ab === 'US' ? us : states.find((x) => x.ab === ab) ?? us
    setRate(s.cents.toFixed(2))
    setMonthlyKwh(String(Math.round(s.kwh)))
  }
  const update = (id: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  const applyPreset = (id: number, label: string) => {
    const p = PRESETS.find((x) => x.label === label)
    if (p) update(id, { label, watts: String(p.watts), hours: String(p.hours) })
    else update(id, { label })
  }
  const addRow = () => {
    setRows((rs) => [...rs, { id: nextId, label: 'TV (55 inch LED)', watts: '80', hours: '5', days: '30', qty: '1' }])
    setNextId((n) => n + 1)
  }

  const dollarsPerKwh = num(rate) / 100
  const results = useMemo(
    () => rows.map((r) => {
      const kwhDay = (num(r.watts) * num(r.hours) * (num(r.qty) || 1)) / 1000
      const days = Math.min(31, num(r.days))
      const kwhMonth = kwhDay * days
      return { id: r.id, kwhDay, kwhMonth, costMonth: kwhMonth * dollarsPerKwh, costYear: kwhMonth * 12 * dollarsPerKwh }
    }),
    [rows, dollarsPerKwh],
  )
  const total = results.reduce((t, r) => ({ kwh: t.kwh + r.kwhMonth, cost: t.cost + r.costMonth }), { kwh: 0, cost: 0 })
  const billEstimate = num(monthlyKwh) * dollarsPerKwh

  const input = 'w-full border border-gray-300 rounded-md px-2 py-2 text-base bg-white focus:outline-none focus:ring-2 focus:ring-blue-500'
  const lbl = 'block text-xs font-semibold text-gray-600 mb-1'

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-blue-100 shadow-sm p-4 sm:p-5">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="ec-state" className={lbl}>Your state</label>
            <select id="ec-state" value={stateAb} onChange={(e) => pickState(e.target.value)} className={input}>
              <option value="US">U.S. average</option>
              {states.map((s) => <option key={s.ab} value={s.ab}>{s.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="ec-rate" className={lbl}>Electricity price (cents per kWh)</label>
            <input id="ec-rate" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} className={input} />
          </div>
        </div>
        <p className="text-xs text-gray-500 mt-2">
          Homes in {st.name} paid {st.cents.toFixed(2)}¢ per kWh on average in {period} (EIA). Your bill lists your own rate; use it for a closer answer.
        </p>
      </div>

      <div className="bg-white rounded-xl border border-blue-100 shadow-sm p-4 sm:p-5">
        <h2 className="text-xl font-heading font-bold text-gray-900 mb-3">Appliance running cost</h2>
        <div className="space-y-4">
          {rows.map((r, i) => {
            const res = results[i]
            return (
              <div key={r.id} className="border border-gray-200 rounded-lg p-3">
                <div className="grid grid-cols-2 sm:grid-cols-12 gap-3">
                  <div className="col-span-2 sm:col-span-4">
                    <label htmlFor={`ec-app-${r.id}`} className={lbl}>Appliance</label>
                    <select id={`ec-app-${r.id}`} value={PRESETS.some((p) => p.label === r.label) ? r.label : 'Custom'} onChange={(e) => applyPreset(r.id, e.target.value)} className={input}>
                      {PRESETS.map((p) => <option key={p.label} value={p.label}>{p.label} ({p.watts.toLocaleString('en-US')} W)</option>)}
                      <option value="Custom">Something else</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor={`ec-w-${r.id}`} className={lbl}>Watts</label>
                    <input id={`ec-w-${r.id}`} inputMode="decimal" value={r.watts} onChange={(e) => update(r.id, { watts: e.target.value })} className={input} />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor={`ec-h-${r.id}`} className={lbl}>Hours a day</label>
                    <input id={`ec-h-${r.id}`} inputMode="decimal" value={r.hours} onChange={(e) => update(r.id, { hours: e.target.value })} className={input} />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor={`ec-d-${r.id}`} className={lbl}>Days a month</label>
                    <input id={`ec-d-${r.id}`} inputMode="numeric" value={r.days} onChange={(e) => update(r.id, { days: e.target.value })} className={input} />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor={`ec-q-${r.id}`} className={lbl}>How many</label>
                    <input id={`ec-q-${r.id}`} inputMode="numeric" value={r.qty} onChange={(e) => update(r.id, { qty: e.target.value })} className={input} />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm">
                  <span><strong>{kwhFmt(res.kwhDay)}</strong> kWh a day</span>
                  <span><strong>{kwhFmt(res.kwhMonth)}</strong> kWh a month</span>
                  <span className="text-blue-800"><strong>{money(res.costMonth)}</strong> a month</span>
                  <span className="text-blue-800"><strong>{money(res.costYear)}</strong> a year</span>
                  {rows.length > 1 && (
                    <button type="button" onClick={() => setRows((rs) => rs.filter((x) => x.id !== r.id))} className="ml-auto text-red-700 text-sm underline">Remove</button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={addRow} className="bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-md px-4 py-2 text-sm">Add another appliance</button>
          {rows.length > 1 && (
            <p className="text-sm text-gray-800">All appliances: <strong>{kwhFmt(total.kwh)} kWh</strong> and <strong className="text-blue-800">{money(total.cost)} a month</strong></p>
          )}
        </div>
        <p className="text-xs text-gray-500 mt-3">kWh = watts × hours ÷ 1,000. Cost = kWh × price per kWh. The wattage on the label is usually the maximum; many appliances draw less most of the time.</p>
      </div>

      <div className="bg-white rounded-xl border border-blue-100 shadow-sm p-4 sm:p-5">
        <h2 className="text-xl font-heading font-bold text-gray-900 mb-3">Monthly electric bill estimate</h2>
        <div className="grid sm:grid-cols-2 gap-4 items-end">
          <div>
            <label htmlFor="ec-month" className={lbl}>kWh you use a month</label>
            <input id="ec-month" inputMode="numeric" value={monthlyKwh} onChange={(e) => setMonthlyKwh(e.target.value)} className={input} />
          </div>
          <div className="text-lg">
            Estimated bill: <strong className="text-blue-800 text-2xl">{money(billEstimate)}</strong> a month
          </div>
        </div>
        <p className="text-xs text-gray-500 mt-2">
          The average home in {st.name} used {Math.round(st.kwh).toLocaleString('en-US')} kWh a month and paid {money(st.bill)} in {billYear} (EIA). Fixed monthly
          customer charges, taxes and seasonal rates can make a real bill a little higher.
        </p>
      </div>
    </div>
  )
}
