import { SITE } from '../../../road-trip-cost/lib'
import { getUsHistory } from '../../../lib/fuelData'

export const revalidate = 86400

// Open dataset (CC BY 4.0): every weekly U.S. average regular gas and diesel price from the EIA.
export async function GET() {
  const gas = getUsHistory('gas')
  const diesel = new Map(getUsHistory('diesel'))
  const body = [
    `# U.S. weekly average retail prices, USD per gallon - source: EIA series EMM_EPMR_PTE_NUS_DPG (regular) and EMD_EPD2D_PTE_NUS_DPG (diesel) - compiled by MPGCalculator.net (${SITE}/gas-prices/history) - CC BY 4.0`,
    'eia_week_of,us_regular_usd_per_gal,us_diesel_usd_per_gal',
    ...gas.map(([d, p]) => `${d},${p.toFixed(3)},${diesel.has(d) ? diesel.get(d)!.toFixed(3) : ''}`),
  ].join('\n') + '\n'
  return new Response(body, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'inline; filename="gas-price-history.csv"', 'Cache-Control': 'public, max-age=3600' } })
}
