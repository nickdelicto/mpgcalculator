import { Metadata } from 'next'
import Link from 'next/link'
import GasAlertBox from '../components/GasAlertBox'
import StateTileMap from '../components/StateTileMap'
import SortableStateTable from '../components/SortableStateTable'
import EnergyLinks from '../components/EnergyLinks'
import { SITE, usd2, prettyDate } from '../road-trip-cost/lib'
import { marketMoves, regionMoves, seasonalNextMonth, getGasTaxes } from '../lib/fuelData'
import { STATE_LIST, stateData, signedCents, changeClass, movedText } from './lib'

export const revalidate = 86400
const URL_ = `${SITE}/gas-prices`

const c1 = (n: number) => `${n.toFixed(2)}¢`
const shortDate = (iso: string) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export async function generateMetadata(): Promise<Metadata> {
  const m = marketMoves('gas')
  const title = `Gas Prices by State and the National Average Gas Price This Week`
  const description = `The national average gas price is ${usd2(m.latest[1])} a gallon for regular (EIA, week of ${prettyDate(m.latest[0])}). See the average gas price in every state on a map, plus diesel prices and gas tax by state.`
  return { title, description, alternates: { canonical: URL_ }, openGraph: { title, description, url: URL_, type: 'website', siteName: 'MPGCalculator.net' } }
}

export default function GasPricesHub() {
  const rows = STATE_LIST.map((s) => ({ ...s, d: stateData(s.ab) }))
  const byGas = [...rows].sort((a, b) => a.d.gas - b.d.gas)
  const cheapest = byGas[0], dearest = byGas[byGas.length - 1]
  const m = marketMoves('gas')
  const dm = marketMoves('diesel')
  const regions = regionMoves('gas')
  const season = seasonalNextMonth('gas', new Date().getUTCMonth() + 1)
  const taxes = getGasTaxes()
  const byTax = [...rows].sort((a, b) => b.d.gasTax - a.d.gasTax)
  const weekOf = m.latest[0]
  const nat = m.latest[1]
  const dirWord = m.weekChange < -0.005 ? 'down' : m.weekChange > 0.005 ? 'up' : 'flat'
  const fell = regions.filter((r) => r.change < -0.005), rose = regions.filter((r) => r.change > 0.005)
  const biggest = regions[0], smallest = regions[regions.length - 1]
  const streakText = m.streak >= 2 ? `, the ${m.streak}${m.streak === 2 ? 'nd' : m.streak === 3 ? 'rd' : 'th'} weekly ${m.dir < 0 ? 'drop' : 'rise'} in a row` : ''
  const yearText = m.yearChange === null ? '' : `${m.yearChange > 0.005 ? 'up' : m.yearChange < -0.005 ? 'down' : 'about even'} ${Math.abs(m.yearChange) >= 0.005 ? signedCents(m.yearChange).replace(/^[+−]/, '') + ' ' : ''}from a year ago`
  const seasonShare = season.years ? Math.round((season.down / season.years) * 100) : 0

  const willDown =
    `Prices are ${m.fourWeekChange < -0.005 ? `falling right now: the national average is down ${signedCents(m.fourWeekChange).slice(1)} over the last four weeks` : m.fourWeekChange > 0.005 ? `rising right now: the national average is up ${signedCents(m.fourWeekChange).slice(1)} over the last four weeks` : 'roughly flat over the last four weeks'}. ` +
    `Looking back at EIA weekly data from ${season.firstYear} to ${season.lastYear}, the average price in ${season.to} was lower than in ${season.from} in ${season.down} of ${season.years} years, and the typical change was ${season.median >= 0 ? '+' : ''}${season.median.toFixed(1)}%. ` +
    `So the calendar alone ${seasonShare >= 60 ? 'leans toward lower prices next month' : seasonShare <= 40 ? 'does not point to lower prices next month' : 'is close to a coin flip for next month'}. Crude oil prices, refinery problems and hurricanes can override any seasonal pattern, so treat this as the odds, not a forecast.`

  const faqs = [
    { q: 'What is the national average gas price this week?', a: `The U.S. average for regular gasoline is ${usd2(nat)} a gallon for the EIA week of ${prettyDate(weekOf)}, ${dirWord === 'flat' ? 'about the same as' : `${dirWord} ${signedCents(m.weekChange).slice(1)} from`} last week${yearText ? ` and ${yearText}` : ''}. Diesel averages ${usd2(dm.latest[1])}.` },
    { q: 'Which state has the cheapest gas?', a: `${cheapest.name} has the lowest average this week at ${usd2(cheapest.d.gas)} a gallon (${cheapest.d.basis}). ${dearest.name} is the most expensive at ${usd2(dearest.d.gas)}.` },
    { q: `Why are gas prices ${dirWord === 'up' ? 'going up' : dirWord === 'down' ? 'going down' : 'so high'}?`, a: `This week the national average ${dirWord === 'flat' ? 'barely moved' : `went ${movedText(m.weekChange)}`}${streakText}. ${fell.length ? `Prices fell in ${fell.length} of ${regions.length} EIA regions` : ''}${fell.length && rose.length ? ' and ' : ''}${rose.length ? `rose in ${rose.length}` : ''}. Weekly moves mostly follow crude oil and wholesale gasoline prices with a lag of a week or two, plus local refinery and supply issues.` },
    { q: 'Will gas prices go down?', a: willDown },
    { q: 'Which state has the highest gas tax?', a: `${byTax[0].name} has the highest state gas tax at ${c1(byTax[0].d.gasTax)} a gallon, and ${byTax[byTax.length - 1].name} the lowest at ${c1(byTax[byTax.length - 1].d.gasTax)} (EIA, ${taxes.effective}). Every state also pays the federal tax of ${taxes.federal.gas}¢ a gallon on gasoline and ${taxes.federal.diesel}¢ on diesel.` },
  ]

  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
    {
      '@context': 'https://schema.org', '@type': 'Dataset',
      name: 'Average gas prices by state, weekly',
      description: `Average retail price of regular gasoline and on-highway diesel for the 50 states and DC for the EIA week of ${prettyDate(weekOf)}, with state gas taxes. States without their own EIA series use their EIA region average.`,
      url: URL_, license: 'https://creativecommons.org/licenses/by/4.0/', isAccessibleForFree: true,
      creator: { '@type': 'Organization', name: 'MPGCalculator.net', url: SITE },
      isBasedOn: ['https://www.eia.gov/dnav/pet/pet_pri_gnd_a_epmr_pte_dpgal_w.htm', 'https://www.eia.gov/dnav/pet/pet_pri_gnd_a_epd2d_pte_dpgal_w.htm', taxes.sourceUrl],
      spatialCoverage: { '@type': 'Place', name: 'United States' }, temporalCoverage: weekOf, dateModified: weekOf,
      variableMeasured: ['Regular gasoline price (USD per gallon)', 'Diesel price (USD per gallon)', 'State gasoline tax (cents per gallon)'],
      distribution: [{ '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `${URL_}/gas-prices-by-state.csv` }],
    },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE },
      { '@type': 'ListItem', position: 2, name: 'Gas Prices by State', item: URL_ },
    ] },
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
      <h1 className="text-3xl md:text-4xl font-heading font-bold text-gray-900 mb-3">Gas prices by state</h1>
      <p className="text-lg text-gray-700 mb-6">
        The national average gas price is <strong>{usd2(nat)} a gallon</strong> for regular this week (EIA, week of {prettyDate(weekOf)}),
        {dirWord === 'flat' ? ' about the same as last week' : ` ${dirWord} ${signedCents(m.weekChange).slice(1)} from last week`}. The cheapest gas is in{' '}
        <strong>{cheapest.name} ({usd2(cheapest.d.gas)})</strong> and the most expensive is in <strong>{dearest.name} ({usd2(dearest.d.gas)})</strong>.
        Tap a state for its own page.
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
        {stat('National average', usd2(nat), 'regular, per gallon')}
        {stat('vs last week', signedCents(m.weekChange), `was ${usd2(m.prev[1])}`, changeClass(m.weekChange))}
        {stat('vs a year ago', signedCents(m.yearChange), m.yearAgo ? `was ${usd2(m.yearAgo[1])}` : '', changeClass(m.yearChange))}
        {stat('Diesel average', usd2(dm.latest[1]), `${signedCents(dm.weekChange)} this week`)}
      </div>

      <section className="mb-10 bg-white rounded-xl border border-blue-100 shadow-sm p-4 sm:p-5">
        <h2 className="text-xl font-heading font-bold text-gray-900 mb-1">Gas price map</h2>
        <p className="text-gray-600 mb-4 text-sm">Average regular gas price by state, week of {prettyDate(weekOf)}. Darker means more expensive.</p>
        <StateTileMap
          caption={`Map of average regular gas prices by state, week of ${prettyDate(weekOf)}`}
          legendFormat={usd2}
          items={rows.map((r) => ({ ab: r.ab, name: r.name, value: r.d.gas, short: usd2(r.d.gas), label: `${r.name}: ${usd2(r.d.gas)} a gallon`, href: `/gas-prices/${r.slug}` }))}
        />
      </section>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-3">
          {dirWord === 'down' ? 'Why gas prices are down this week' : dirWord === 'up' ? 'Why gas prices are up this week' : 'Gas prices this week'}
        </h2>
        <ul className="list-disc pl-5 space-y-2 text-gray-800">
          <li>The U.S. average for regular {dirWord === 'flat' ? 'held at' : dirWord === 'down' ? 'fell' : 'rose'} {dirWord === 'flat' ? '' : `${signedCents(m.weekChange).slice(1)} to `}<strong>{usd2(nat)}</strong>{streakText}.</li>
          <li>Over the last four weeks the average is {movedText(m.fourWeekChange)} (from {usd2(m.fourAgo[1])}){m.yearAgo ? <>, and it is {movedText(m.yearChange)} compared with a year ago ({usd2(m.yearAgo[1])} on {shortDate(m.yearAgo[0])})</> : null}.</li>
          <li>The 52-week high was {usd2(m.hi[1])} on {shortDate(m.hi[0])} and the low was {usd2(m.lo[1])} on {shortDate(m.lo[0])}.</li>
          <li>
            {fell.length === regions.length ? 'Every EIA region was down. ' : rose.length === regions.length ? 'Every EIA region was up. ' : `${fell.length} of ${regions.length} EIA regions were down and ${rose.length} were up. `}
            {fell.length ? <>The biggest drop was in the {biggest.name} ({signedCents(biggest.change)} to {usd2(biggest.price)}). </> : null}
            {rose.length ? <>The biggest rise was in the {smallest.name} ({signedCents(smallest.change)} to {usd2(smallest.price)}).</> : fell.length > 1 ? <>The smallest drop was in the {smallest.name} ({signedCents(smallest.change)}).</> : null}
          </li>
          <li>Diesel {dm.weekChange < -0.005 ? 'fell' : dm.weekChange > 0.005 ? 'rose' : 'held'} {signedCents(dm.weekChange).replace(/^[+−]/, '')} to {usd2(dm.latest[1])}. See <Link href="/diesel-prices" className="text-blue-700 underline">diesel prices</Link>.</li>
        </ul>
        <p className="text-sm text-gray-600 mt-3">
          These figures come straight from the EIA weekly retail price survey. They show what changed, not the cause. Pump prices usually follow crude oil and
          wholesale gasoline with a lag of a week or two, and EIA&apos;s weekly <a href="https://www.eia.gov/petroleum/weekly/" className="underline" rel="noopener" target="_blank">This Week in Petroleum</a> explains the market behind the numbers.
        </p>
      </section>

      <section className="mb-10 bg-blue-50/60 rounded-xl border border-blue-100 p-5">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-2">Will gas prices go down?</h2>
        <p className="text-gray-800">{willDown}</p>
        <p className="text-sm text-gray-600 mt-2">See every week since 1990 on the <Link href="/gas-prices/history" className="text-blue-700 underline">gas price history</Link> page.</p>
      </section>

      <div className="mb-10"><GasAlertBox source="gas-prices-hub" /></div>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-1">Average gas price by state</h2>
        <p className="text-gray-600 mb-3 text-sm">Regular and diesel per gallon this week, plus the state tax per gallon of gas. Tap a column to sort.</p>
        <SortableStateTable
          caption="Average gas price, diesel price and gas tax by state"
          cols={[
            { key: 'gas', label: 'Regular' },
            { key: 'chg', label: 'vs last week', hideMobile: true },
            { key: 'diesel', label: 'Diesel' },
            { key: 'tax', label: 'Gas tax' },
            { key: 'ev', label: 'Full EV charge', hideMobile: true },
          ]}
          rows={rows.map((r) => ({
            name: r.name,
            href: `/gas-prices/${r.slug}`,
            cells: {
              gas: { v: r.d.gas, text: usd2(r.d.gas), className: 'font-semibold' },
              chg: { v: r.d.change, text: signedCents(r.d.change), className: changeClass(r.d.change) },
              diesel: { v: r.d.diesel, text: usd2(r.d.diesel) },
              tax: { v: r.d.gasTax, text: c1(r.d.gasTax) },
              ev: { v: r.d.fullCharge, text: usd2(r.d.fullCharge) },
            },
          }))}
        />
        <p className="text-xs text-gray-500 mt-2">
          Gas and diesel: EIA weekly retail prices, week of {prettyDate(weekOf)}. Only some states have their own EIA weekly series (9 for gas, 1 for diesel); the rest show their EIA region average, which each state page names.
          Gas tax: state taxes and fees per gallon, not counting the {taxes.federal.gas}¢ federal tax or local taxes (EIA, {taxes.effective}). Full EV charge: 75 kWh at the state&apos;s average home electricity price
          ({rows[0].d.elecPeriod}). <a href="/gas-prices/gas-prices-by-state.csv" className="underline">Download this table (CSV)</a>.
        </p>
      </section>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-2">Gas tax by state</h2>
        <p className="text-gray-700 mb-3">
          Every gallon of gas includes the federal tax of <strong>{taxes.federal.gas}¢</strong> ({taxes.federal.diesel}¢ for diesel) plus a state tax that averages {c1(taxes.stateAverage.gas)}.
          {' '}<strong>{byTax[0].name}</strong> has the highest state gas tax at {c1(byTax[0].d.gasTax)} a gallon, followed by {byTax[1].name} ({c1(byTax[1].d.gasTax)}) and {byTax[2].name} ({c1(byTax[2].d.gasTax)}).
          {' '}<strong>{byTax[byTax.length - 1].name}</strong> has the lowest at {c1(byTax[byTax.length - 1].d.gasTax)}. Some states set the rate as a percentage of price and adjust it once or twice a year, so these are the rates in effect in {taxes.effective}.
        </p>
        <SortableStateTable
          caption="Gas tax and diesel tax by state, cents per gallon"
          cols={[
            { key: 'gt', label: 'State gas tax' },
            { key: 'gtot', label: 'With federal' },
            { key: 'dt', label: 'State diesel tax', hideMobile: true },
            { key: 'dtot', label: 'Diesel with federal', hideMobile: true },
          ]}
          rows={rows.map((r) => ({
            name: r.name,
            href: `/gas-prices/${r.slug}`,
            cells: {
              gt: { v: r.d.gasTax, text: c1(r.d.gasTax), className: 'font-semibold' },
              gtot: { v: r.d.gasTax + taxes.federal.gas, text: c1(r.d.gasTax + taxes.federal.gas) },
              dt: { v: r.d.dieselTax, text: c1(r.d.dieselTax) },
              dtot: { v: r.d.dieselTax + taxes.federal.diesel, text: c1(r.d.dieselTax + taxes.federal.diesel) },
            },
          }))}
        />
        <p className="text-xs text-gray-500 mt-2">
          Source: U.S. Energy Information Administration, <a href={taxes.sourceUrl} className="underline" rel="noopener">Federal and state motor fuels taxes</a> ({taxes.effective}, revised August 2026).
          State tax includes excise tax plus other per-gallon state taxes and fees. County and city fuel taxes are not included.
        </p>
      </section>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-3">Gas price questions</h2>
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
        Prices: U.S. Energy Information Administration weekly retail gasoline and diesel prices, published every Monday. Electricity: EIA average residential price ({rows[0].d.elecPeriod}).
        Work out your own car with the <Link href="/ev-charging-cost-calculator" className="underline">EV charging cost calculator</Link> or a trip with the <Link href="/road-trip-cost-calculator" className="underline">road trip cost calculator</Link>.
      </p>

      <EnergyLinks current="/gas-prices" />
    </div>
  )
}
