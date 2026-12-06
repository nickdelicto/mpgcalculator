import { SITE } from '../../road-trip-cost/lib'
import { getGasTaxes } from '../../lib/fuelData'
import { STATE_LIST, stateData } from '../lib'

export const revalidate = 86400

// Open dataset (CC BY 4.0): this week's gas and diesel price plus gas tax for every state.
export async function GET() {
  const taxes = getGasTaxes()
  const rows = STATE_LIST.map((s) => ({ s, d: stateData(s.ab) }))
  const weekOf = rows[0].d.weekOf
  const q = (t: string) => `"${t.replace(/"/g, '""')}"`
  const body = [
    `# Gas prices by state, EIA week of ${weekOf} - sources: EIA weekly retail gasoline and diesel prices; EIA Federal and state motor fuels taxes (${taxes.effective}) - compiled by MPGCalculator.net (${SITE}/gas-prices) - CC BY 4.0`,
    'state,abbr,eia_week_of,regular_usd_per_gal,regular_basis,diesel_usd_per_gal,diesel_basis,state_gas_tax_cents_per_gal,state_diesel_tax_cents_per_gal,federal_gas_tax_cents,federal_diesel_tax_cents',
    ...rows.map(({ s, d }) => [q(s.name), s.ab, weekOf, d.gas.toFixed(3), q(d.basis), d.diesel.toFixed(3), q(d.dieselBasis), d.gasTax.toFixed(2), d.dieselTax.toFixed(2), taxes.federal.gas, taxes.federal.diesel].join(',')),
  ].join('\n') + '\n'
  return new Response(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'inline; filename="gas-prices-by-state.csv"', 'Cache-Control': 'public, max-age=3600' } })
}
