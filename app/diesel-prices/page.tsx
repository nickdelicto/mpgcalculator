import { Metadata } from 'next'
import Link from 'next/link'
import StateTileMap from '../components/StateTileMap'
import SortableStateTable from '../components/SortableStateTable'
import EnergyLinks from '../components/EnergyLinks'
import GasAlertBox from '../components/GasAlertBox'
import PriceChart from '../road-trip-cost/PriceChart'
import { SITE, usd, usd2, prettyDate } from '../road-trip-cost/lib'
import { getDieselPrices, getUsHistory, getGasTaxes, marketMoves, regionMoves, seasonalNextMonth, yearlyStats, REGION_LIST } from '../lib/fuelData'
import { STATE_LIST, stateData, signedCents, changeClass, movedText } from '../gas-prices/lib'

export const revalidate = 86400
const URL_ = `${SITE}/diesel-prices`
const shortDate = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export async function generateMetadata(): Promise<Metadata> {
  const m = marketMoves('diesel')
  const title = 'Diesel Prices This Week, National Average and Diesel Prices by State'
  const description = `The average diesel price in the U.S. is ${usd2(m.latest[1])} a gallon (EIA, week of ${prettyDate(m.latest[0])}). Diesel prices by region and state on a map, the weekly trend and diesel price history since 1994.`
  return { title, description, alternates: { canonical: URL_ }, openGraph: { title, description, url: URL_, type: 'website', siteName: 'MPGCalculator.net' } }
}

export default function DieselPricesPage() {
  const diesel = getDieselPrices()
  const m = marketMoves('diesel')
  const gm = marketMoves('gas')
  const regions = regionMoves('diesel')
  const taxes = getGasTaxes()
  const season = seasonalNextMonth('diesel', new Date().getUTCMonth() + 1)
  const rows = STATE_LIST.map((s) => ({ ...s, d: stateData(s.ab) }))
  const hist = getUsHistory('diesel')
  const allHigh = hist.reduce((a, b) => (b[1] > a[1] ? b : a))
  const gasYears = new Map(yearlyStats('gas').map((y) => [y.year, y.avg]))
  const spreads = yearlyStats('diesel')
    .filter((y) => y.weeks >= 50 && gasYears.has(y.year))
    .map((y) => ({ year: y.year, diesel: y.avg, gas: gasYears.get(y.year)!, spread: y.avg - gasYears.get(y.year)! }))
  const recent = spreads.filter((s) => s.year >= spreads[spreads.length - 1].year - 9)
  const avgSpread10 = recent.reduce((t, s) => t + s.spread, 0) / recent.length
  const spreadNow = m.latest[1] - gm.latest[1]
  const weekOf = m.latest[0]
  const nat = m.latest[1]
  const usHist = diesel.history?.US ?? []
  const cheapestRegion = [...regions].sort((a, b) => a.price - b.price)[0]
  const dearestRegion = [...regions].sort((a, b) => b.price - a.price)[0]
  const seasonShare = season.years ? Math.round((season.down / season.years) * 100) : 0
  const chartFrom = `${Number(weekOf.slice(0, 4)) - 2}-01-01`

  const willDown =
    `Diesel is ${m.fourWeekChange < -0.005 ? `falling: the national average is down ${signedCents(m.fourWeekChange).slice(1)} over four weeks` : m.fourWeekChange > 0.005 ? `rising: the national average is up ${signedCents(m.fourWeekChange).slice(1)} over four weeks` : 'roughly flat over the last four weeks'}. ` +
    `In EIA data from ${season.firstYear} to ${season.lastYear}, the average diesel price in ${season.to} was lower than in ${season.from} in ${season.down} of ${season.years} years (typical change ${season.median >= 0 ? '+' : ''}${season.median.toFixed(1)}%), so the calendar ${seasonShare >= 60 ? 'leans toward lower prices' : seasonShare <= 40 ? 'does not favor lower prices' : 'is close to a coin flip'}. Crude oil and heating oil demand in winter move diesel more than the calendar does.`

  const faqs = [
    { q: 'What is the average diesel price right now?', a: `The U.S. average for on-highway diesel is ${usd2(nat)} a gallon for the EIA week of ${prettyDate(weekOf)}, ${movedText(m.weekChange)} from last week${m.yearChange !== null ? ` and ${movedText(m.yearChange)} from a year ago` : ''}.` },
    { q: 'Why is diesel more expensive than gas?', a: `Diesel costs ${usd2(spreadNow)} more than regular gas this week. Over the last ${recent.length} full years the gap averaged ${usd2(avgSpread10)} a gallon. Part of it is tax: the federal tax is ${taxes.federal.diesel}¢ a gallon on diesel against ${taxes.federal.gas}¢ on gas, and state diesel taxes average ${taxes.stateAverage.diesel.toFixed(1)}¢ against ${taxes.stateAverage.gas.toFixed(1)}¢. Diesel also competes with heating oil and freight demand, and it is more expensive to refine to today's ultra low sulfur standard.` },
    { q: 'Where is diesel cheapest?', a: `Among EIA regions this week, the ${cheapestRegion.name} has the lowest average at ${usd2(cheapestRegion.price)} and ${dearestRegion.name} the highest at ${usd2(dearestRegion.price)}. EIA publishes weekly diesel prices for California and for regions, not for every state.` },
    { q: 'Will diesel prices go down?', a: willDown },
    { q: 'What was the highest diesel price ever?', a: `The highest weekly U.S. average in EIA records going back to 1994 is ${usd2(allHigh[1])} a gallon, in the week of ${prettyDate(allHigh[0])}.` },
  ]
  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
    {
      '@context': 'https://schema.org', '@type': 'Dataset',
      name: 'Average U.S. diesel prices, weekly, national and by region',
      description: `Weekly average retail on-highway diesel price for the U.S., EIA regions and California, plus the U.S. weekly series since ${hist[0][0].slice(0, 4)}. Latest week ${prettyDate(weekOf)}.`,
      url: URL_, license: 'https://creativecommons.org/licenses/by/4.0/', isAccessibleForFree: true,
      creator: { '@type': 'Organization', name: 'MPGCalculator.net', url: SITE },
      isBasedOn: diesel.sourceUrl, spatialCoverage: { '@type': 'Place', name: 'United States' },
      temporalCoverage: `${hist[0][0]}/${weekOf}`, dateModified: weekOf,
      variableMeasured: 'On-highway diesel retail price (USD per gallon)',
      distribution: [{ '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `${SITE}/gas-prices/history/gas-price-history.csv` }],
    },
  ]

  const stat = (k: string, v: string, sub: string, cls = 'text-blue-800') => (
    <div key={k} className="bg-white rounded-xl border border-blue-100 shadow-sm p-4">
      <div className="text-xs uppercase tracking-wide text-gray-500">{k}</div>
      <div className={`text-2xl font-bold ${cls}`}>{v}</div>
      <div className="text-xs text-gray-500 mt-0.5">{sub}</div>
    </div>
  )

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <h1 className="text-3xl md:text-4xl font-heading font-bold text-gray-900 mb-3">Diesel prices this week</h1>
      <p className="text-lg text-gray-700 mb-6">
        The average diesel price in the U.S. is <strong>{usd2(nat)} a gallon</strong> for the week of {prettyDate(weekOf)}, {movedText(m.weekChange)} from last week.
        That is {usd2(spreadNow)} more than a gallon of regular gas ({usd2(gm.latest[1])}). Diesel is cheapest in the {cheapestRegion.name} ({usd2(cheapestRegion.price)}) and most expensive in {dearestRegion.name} ({usd2(dearestRegion.price)}).
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
        {stat('U.S. diesel average', usd2(nat), 'per gallon, all types')}
        {stat('vs last week', signedCents(m.weekChange), `was ${usd2(m.prev[1])}`, changeClass(m.weekChange))}
        {stat('vs a year ago', signedCents(m.yearChange), m.yearAgo ? `was ${usd2(m.yearAgo[1])}` : '', changeClass(m.yearChange))}
        {stat('Diesel minus gas', usd2(spreadNow), `${recent.length}-year average ${usd2(avgSpread10)}`)}
      </div>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-1">Average diesel price by region</h2>
        <p className="text-gray-600 mb-3 text-sm">EIA weekly on-highway diesel, week of {prettyDate(weekOf)}.</p>
        <div className="bg-white rounded-xl border border-blue-100 shadow-sm overflow-hidden">
          <table className="w-full text-[13px] sm:text-sm">
            <thead className="bg-blue-50 text-gray-700">
              <tr><th className="text-left px-2 py-3 sm:p-3">Region</th><th className="text-right px-2 py-3 sm:p-3">Diesel</th><th className="text-right px-2 py-3 sm:p-3">vs last week</th><th className="text-right px-2 py-3 sm:p-3">vs 6 weeks ago</th></tr>
            </thead>
            <tbody>
              <tr className="border-t border-blue-50 font-semibold">
                <td className="px-2 py-2.5 sm:p-3">U.S. average</td>
                <td className="px-2 py-2.5 sm:p-3 text-right">{usd2(nat)}</td>
                <td className={`px-2 py-2.5 sm:p-3 text-right ${changeClass(m.weekChange)}`}>{signedCents(m.weekChange)}</td>
                <td className={`px-2 py-2.5 sm:p-3 text-right ${changeClass(usHist.length ? nat - usHist[0] : null)}`}>{usHist.length ? signedCents(nat - usHist[0]) : 'n/a'}</td>
              </tr>
              {REGION_LIST.map((r) => regions.find((x) => x.key === r.key)).filter((r): r is NonNullable<typeof r> => Boolean(r)).map((r) => (
                <tr key={r.key} className="border-t border-blue-50">
                  <td className="px-2 py-2.5 sm:p-3">{r.name}</td>
                  <td className="px-2 py-2.5 sm:p-3 text-right">{usd2(r.price)}</td>
                  <td className={`px-2 py-2.5 sm:p-3 text-right ${changeClass(r.change)}`}>{signedCents(r.change)}</td>
                  <td className={`px-2 py-2.5 sm:p-3 text-right ${changeClass(r.sixWeek)}`}>{signedCents(r.sixWeek)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mb-10 bg-white rounded-xl border border-blue-100 shadow-sm p-4 sm:p-5">
        <h2 className="text-xl font-heading font-bold text-gray-900 mb-1">Diesel price map</h2>
        <p className="text-gray-600 mb-4 text-sm">
          Each state shows the diesel price for its EIA region (California has its own). States in the same region share a color. Tap a state for its gas, diesel and tax page.
        </p>
        <StateTileMap
          caption={`Map of average diesel prices by state, week of ${prettyDate(weekOf)}`}
          legendFormat={usd2}
          items={rows.map((r) => ({ ab: r.ab, name: r.name, value: r.d.diesel, short: usd2(r.d.diesel), label: `${r.name}: diesel ${usd2(r.d.diesel)} a gallon (${r.d.dieselOwnSeries ? 'state average' : r.d.dieselBasis})`, href: `/gas-prices/${r.slug}` }))}
        />
      </section>

      <section className="mb-10 bg-white rounded-xl border border-blue-100 shadow-sm p-4 sm:p-5">
        <h2 className="text-xl font-heading font-bold text-gray-900 mb-1">Diesel vs gas since {chartFrom.slice(0, 4)}</h2>
        <p className="text-gray-600 mb-3 text-sm">
          Weekly U.S. average. <span className="inline-block w-3 h-0.5 align-middle bg-amber-600 mx-1" aria-hidden />diesel <span className="inline-block w-3 h-0.5 align-middle bg-blue-600 mx-1 ml-3" aria-hidden />regular gas
        </p>
        <PriceChart
          series={getUsHistory('gas').filter(([d]) => d >= chartFrom)}
          series2={hist.filter(([d]) => d >= chartFrom)}
          marks={[]}
          ariaLabel={`Weekly U.S. diesel and regular gas prices since ${chartFrom.slice(0, 4)}`}
        />
        <p className="text-xs text-gray-500 mt-2">
          Record high diesel: {usd2(allHigh[1])} in the week of {shortDate(allHigh[0])}. 52-week range: {usd2(m.lo[1])} to {usd2(m.hi[1])}. Full yearly averages since {hist[0][0].slice(0, 4)} are on the <Link href="/gas-prices/history" className="underline">gas and diesel price history</Link> page.
        </p>
      </section>

      <section className="mb-10 bg-blue-50/60 rounded-xl border border-blue-100 p-5">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-2">Will diesel prices go down?</h2>
        <p className="text-gray-800">{willDown}</p>
      </section>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-1">Diesel prices by state</h2>
        <p className="text-gray-600 mb-3 text-sm">This week&apos;s diesel price for each state (its EIA region unless noted) and the state diesel tax per gallon. Tap a column to sort.</p>
        <SortableStateTable
          caption="Diesel price and diesel tax by state"
          cols={[
            { key: 'diesel', label: 'Diesel' },
            { key: 'tax', label: 'State diesel tax' },
            { key: 'gas', label: 'Regular gas', hideMobile: true },
          ]}
          rows={rows.map((r) => ({
            name: r.name,
            href: `/gas-prices/${r.slug}`,
            cells: {
              diesel: { v: r.d.diesel, text: usd2(r.d.diesel), className: 'font-semibold' },
              tax: { v: r.d.dieselTax, text: `${r.d.dieselTax.toFixed(2)}¢` },
              gas: { v: r.d.gas, text: usd2(r.d.gas) },
            },
          }))}
        />
        <p className="text-xs text-gray-500 mt-2">
          Diesel taxes are state taxes and fees per gallon from the EIA ({taxes.effective}); add {taxes.federal.diesel}¢ federal. Gas taxes and gas prices for every state are on the <Link href="/gas-prices" className="underline">gas prices by state</Link> page.
        </p>
      </section>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-2">What diesel costs per mile</h2>
        <p className="text-gray-700 mb-3">At this week&apos;s U.S. average of {usd2(nat)} a gallon.</p>
        <div className="bg-white rounded-xl border border-blue-100 shadow-sm overflow-hidden">
          <table className="w-full text-[13px] sm:text-sm">
            <thead className="bg-blue-50 text-gray-700"><tr><th className="text-left px-2 py-3 sm:p-3">Vehicle</th><th className="text-right px-2 py-3 sm:p-3">Per mile</th><th className="text-right px-2 py-3 sm:p-3">500 miles</th><th className="text-right px-2 py-3 sm:p-3">1,000 miles</th></tr></thead>
            <tbody>
              {[
                ['Diesel car, 40 MPG', 40], ['Diesel pickup, 22 MPG', 22], ['Heavy duty pickup towing, 14 MPG', 14], ['Diesel motorhome, 10 MPG', 10], ['Semi truck, 6.5 MPG', 6.5],
              ].map(([label, mpg]) => (
                <tr key={label as string} className="border-t border-blue-50">
                  <td className="px-2 py-2.5 sm:p-3">{label}</td>
                  <td className="px-2 py-2.5 sm:p-3 text-right">{((nat / (mpg as number)) * 100).toFixed(1)}¢</td>
                  <td className="px-2 py-2.5 sm:p-3 text-right">{usd((nat / (mpg as number)) * 500)}</td>
                  <td className="px-2 py-2.5 sm:p-3 text-right">{usd((nat / (mpg as number)) * 1000)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-gray-600 mt-2">
          Planning a drive? The <Link href="/road-trip-cost-calculator" className="text-blue-700 underline">road trip cost calculator</Link> works for diesel too: enter your diesel MPG and today&apos;s diesel price.
        </p>
      </section>

      <div className="mb-10"><GasAlertBox source="diesel-prices" /></div>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-3">Diesel price questions</h2>
        <div className="space-y-3">
          {faqs.map((f) => (
            <details key={f.q} className="bg-white rounded-xl border border-blue-100 p-4 shadow-sm" open>
              <summary className="font-semibold text-gray-900 cursor-pointer">{f.q}</summary>
              <p className="text-gray-700 mt-2">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <p className="text-xs text-gray-500">
        Source: U.S. Energy Information Administration, <a href={diesel.sourceUrl} className="underline" rel="noopener">weekly retail on-highway diesel prices</a> (all types, including taxes), published every Monday, and the EIA weekly U.S. diesel series since {hist[0][0].slice(0, 4)}.
      </p>

      <EnergyLinks current="/diesel-prices" />
    </div>
  )
}
