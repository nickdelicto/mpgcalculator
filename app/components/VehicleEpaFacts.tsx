import { readFileSync } from 'fs'
import path from 'path'
import { BatteryCharging, DollarSign, Gauge, PlugZap } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import { getGasPrices, prettyDate } from '../road-trip-cost/lib'
import type { Vehicle } from '../types/vehicle'

// EPA extras for a vehicle page: type badge, EV range, charge time, annual fuel
// cost (EPA's estimate plus one at this week's prices) and 5-year save/spend.
// Server component; data comes from vehicle_data.vehicle_extra via /api/vehicles/details.

const MILES_PER_YEAR = 15000 // EPA's assumption (55% city, 45% highway)

const TYPE_LABELS: Record<string, string> = {
  EV: 'Electric',
  Hybrid: 'Hybrid',
  'Plug-in Hybrid': 'Plug-in Hybrid',
  Diesel: 'Diesel',
  FFV: 'Flex Fuel (E85)',
  CNG: 'Natural Gas',
  FCV: 'Hydrogen Fuel Cell',
  Bifuel: 'Bi-fuel',
}

const n = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const x = Number(v)
  return Number.isFinite(x) ? x : null
}
const usd = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`

/** Badge label for the vehicle type, or null for a plain gas car. */
export function vehicleTypeLabel(v: Pick<Vehicle, 'atvType'>): string | null {
  if (!v.atvType) return null
  for (const [k, label] of Object.entries(TYPE_LABELS)) if (v.atvType.startsWith(k)) return label
  return v.atvType
}

function usElectricityCents(): { cents: number; period: string } | null {
  for (const f of ['electricity-prices.live.json', 'electricity-prices.json']) {
    try {
      const j = JSON.parse(readFileSync(path.join(process.cwd(), 'data', f), 'utf8'))
      const cents = Number(j?.centsPerKwh?.US)
      if (cents > 0) return { cents, period: String(j.period || '') }
    } catch {
      // try the next file
    }
  }
  return null
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="bg-gray-600/50 p-4 rounded-lg min-w-0">
      <p className="text-gray-300 text-sm">{label}</p>
      <p className="text-2xl font-mono text-green-400 break-words">{value}</p>
      {note && <p className="text-gray-400 text-xs mt-1">{note}</p>}
    </div>
  )
}

export default function VehicleEpaFacts({ vehicle }: { vehicle: Vehicle }) {
  const type = vehicle.atvType ?? ''
  const isEv = type === 'EV' || vehicle.fuelType1 === 'Electricity'
  const isPhev = type.startsWith('Plug-in') || vehicle.fuelType2 === 'Electricity'
  const range = n(vehicle.rangeMi)
  const evRange = isPhev ? n(vehicle.rangeA) : null
  const charge240 = n(vehicle.charge240)
  const fuelCost = n(vehicle.fuelCost08)
  const saveSpend = n(vehicle.youSaveSpend)
  const feScore = n(vehicle.feScore)
  const comb = n(vehicle.comb08)
  const combE = n(vehicle.combE)

  // Annual cost at this week's prices: regular-gas cars (EIA weekly regular) and EVs (EIA residential electricity).
  let live: { cost: number; basis: string } | null = null
  if (isEv && combE) {
    const elec = usElectricityCents()
    if (elec) live = { cost: (MILES_PER_YEAR * combE * elec.cents) / 100 / 100, basis: `U.S. average home electricity of ${elec.cents.toFixed(1)}¢/kWh${elec.period ? ` (${elec.period})` : ''}` }
  } else if (!isPhev && vehicle.fuelType1 === 'Regular Gasoline' && !vehicle.fuelType2 && comb) {
    const gas = getGasPrices()
    live = { cost: (MILES_PER_YEAR / comb) * gas.prices.US, basis: `U.S. average regular gas of $${gas.prices.US.toFixed(2)} a gallon (EIA, week of ${prettyDate(gas.weekOf)})` }
  }

  const stats: { label: string; value: string; note?: string }[] = []
  if (isEv && range) stats.push({ label: 'EPA range', value: `${range} miles`, note: 'On a full charge' })
  if (isPhev && evRange) stats.push({ label: 'Electric range', value: `${evRange} miles`, note: range ? `${range} miles total with gas` : undefined })
  if ((isEv || isPhev) && charge240) stats.push({ label: 'Charge time at 240V', value: `${charge240} hours`, note: 'Empty to full on a Level 2 charger' })
  if (fuelCost) stats.push({ label: 'EPA annual fuel cost', value: usd(fuelCost), note: '15,000 miles a year at EPA fuel prices' })
  if (live) stats.push({ label: "At this week's prices", value: `${usd(live.cost)}/yr`, note: `${usd(live.cost / 12)} a month` })
  if (feScore && feScore > 0) stats.push({ label: 'EPA fuel economy score', value: `${feScore}/10` })

  if (stats.length === 0 && saveSpend === null) return null
  const title = `${vehicle.year} ${vehicle.make} ${vehicle.model}`

  return (
    <Card className="bg-gray-800 border-gray-700 mb-8">
      <CardHeader>
        <CardTitle className="text-xl text-white flex items-center gap-2">
          {isEv || isPhev ? <PlugZap className="h-6 w-6 text-green-400" /> : <DollarSign className="h-6 w-6 text-green-400" />}
          {isEv ? 'Range, Charging and Fuel Cost' : isPhev ? 'Electric Range and Fuel Cost' : 'Fuel Cost'}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {stats.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {stats.map((s) => <Stat key={s.label} {...s} />)}
          </div>
        )}
        {saveSpend !== null && saveSpend !== 0 && (
          <div className={`p-4 rounded-lg border ${saveSpend > 0 ? 'bg-green-900/30 border-green-800/50' : 'bg-orange-900/30 border-orange-800/50'}`}>
            <p className="text-gray-100 flex items-start gap-2">
              <Gauge className={`h-5 w-5 mt-0.5 shrink-0 ${saveSpend > 0 ? 'text-green-400' : 'text-orange-400'}`} />
              <span>
                The EPA estimates you {saveSpend > 0 ? 'save' : 'spend'} <strong>{usd(Math.abs(saveSpend))}</strong>
                {saveSpend > 0 ? ' in fuel costs' : ' more on fuel'} over 5 years with the {title} compared to the average new vehicle.
              </span>
            </p>
          </div>
        )}
        <p className="text-gray-400 text-xs leading-relaxed">
          {isEv && vehicle.evMotor ? <>Motor: {vehicle.evMotor}. </> : null}
          {combE ? <>Uses {combE.toFixed(0)} kWh per 100 miles. </> : null}
          EPA cost figures assume 15,000 miles a year, 55% city driving, and the fuel prices EPA used when it rated the vehicle.
          {live ? <> The &quot;this week&quot; estimate uses the {live.basis}.</> : null}
          {isEv || isPhev ? (
            <> See what charging costs where you live with our <a href="/ev-charging-cost-calculator" className="text-blue-400 hover:text-blue-300">EV charging cost calculator</a>.</>
          ) : null}
        </p>
      </CardContent>
    </Card>
  )
}

export function VehicleTypeBadge({ vehicle }: { vehicle: Vehicle }) {
  const label = vehicleTypeLabel(vehicle)
  if (!label) return null
  const ev = label === 'Electric' || label === 'Plug-in Hybrid'
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-semibold ${ev ? 'bg-green-500/20 text-green-200 border border-green-400/40' : 'bg-blue-500/20 text-blue-100 border border-blue-300/40'}`}>
      {ev ? <BatteryCharging className="h-4 w-4" /> : null}
      {label}
    </span>
  )
}
