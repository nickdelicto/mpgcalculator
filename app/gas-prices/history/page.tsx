import { Metadata } from 'next'
import Link from 'next/link'
import PriceChart from '../../road-trip-cost/PriceChart'
import EnergyLinks from '../../components/EnergyLinks'
import { SITE, usd2, prettyDate } from '../../road-trip-cost/lib'
import { getUsHistory, yearlyStats } from '../../lib/fuelData'

export const revalidate = 86400
const URL_ = `${SITE}/gas-prices/history`

export async function generateMetadata(): Promise<Metadata> {
  const weeks = getUsHistory('gas')
  const title = 'Gas Price History and Average Gas Price by Year Since 1990'
  const description = `Weekly U.S. average gas prices from ${weeks[0][0].slice(0, 4)} to ${prettyDate(weeks[weeks.length - 1][0])}, the average gas price for every year, record highs and lows, and diesel since 1994. Free CSV download.`
  return { title, description, alternates: { canonical: URL_ }, openGraph: { title, description, url: URL_, type: 'website', siteName: 'MPGCalculator.net' } }
}

export default function GasPriceHistoryPage() {
  const weeks = getUsHistory('gas')
  const dweeks = getUsHistory('diesel')
  const years = yearlyStats('gas')
  const dyears = new Map(yearlyStats('diesel').map((y) => [y.year, y]))
  const latest = weeks[weeks.length - 1]
  const high = weeks.reduce((a, b) => (b[1] > a[1] ? b : a))
  const low = weeks.reduce((a, b) => (b[1] < a[1] ? b : a))
  const lowSince2005 = weeks.filter((w) => w[0] >= '2005-01-01').reduce((a, b) => (b[1] < a[1] ? b : a))
  const full = years.filter((y) => y.weeks >= 50)
  const topYear = full.reduce((a, b) => (b.avg > a.avg ? b : a))
  const lastFull = full[full.length - 1]
  const prevFull = full[full.length - 2]
  const current = years[years.length - 1]
  const tenAgo = full.find((y) => y.year === lastFull.year - 10)
  const firstYear = years[0].year
  const partialFirst = years[0].weeks < 50

  const faqs = [
    { q: 'What is the highest gas price ever in the U.S.?', a: `The highest weekly national average for regular gas in EIA records is ${usd2(high[1])} a gallon, in the week of ${prettyDate(high[0])}. These are actual prices at the time, not adjusted for inflation.` },
    { q: `What was the average gas price in ${lastFull.year}?`, a: `Regular gas averaged ${usd2(lastFull.avg)} a gallon in ${lastFull.year}, ${lastFull.avg > prevFull.avg ? 'up' : 'down'} from ${usd2(prevFull.avg)} in ${prevFull.year}. It ranged from ${usd2(lastFull.low[1])} to ${usd2(lastFull.high[1])} during the year.` },
    { q: 'Which year had the most expensive gas?', a: `${topYear.year} had the highest yearly average at ${usd2(topYear.avg)} a gallon, based on EIA weekly prices since ${firstYear}.` },
    { q: 'When was gas cheapest?', a: `The lowest weekly average in this data is ${usd2(low[1])} in the week of ${prettyDate(low[0])}. Since 2005 the low point was ${usd2(lowSince2005[1])} in the week of ${prettyDate(lowSince2005[0])}.` },
  ]
  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
    {
      '@context': 'https://schema.org', '@type': 'Dataset',
      name: 'U.S. weekly average gas and diesel price history',
      description: `Weekly U.S. average retail price of regular gasoline since ${weeks[0][0]} and on-highway diesel since ${dweeks[0][0]}, from the U.S. Energy Information Administration, with yearly averages.`,
      url: URL_, license: 'https://creativecommons.org/licenses/by/4.0/', isAccessibleForFree: true,
      creator: { '@type': 'Organization', name: 'MPGCalculator.net', url: SITE },
      isBasedOn: ['https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=pet&s=emm_epmr_pte_nus_dpg&f=w', 'https://www.eia.gov/dnav/pet/hist/LeafHandler.ashx?n=pet&s=emd_epd2d_pte_nus_dpg&f=w'],
      spatialCoverage: { '@type': 'Place', name: 'United States' }, temporalCoverage: `${weeks[0][0]}/${latest[0]}`, dateModified: latest[0],
      variableMeasured: ['Regular gasoline retail price (USD per gallon)', 'On-highway diesel retail price (USD per gallon)'],
      distribution: [{ '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: `${URL_}/gas-price-history.csv` }],
    },
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE },
      { '@type': 'ListItem', position: 2, name: 'Gas Prices by State', item: `${SITE}/gas-prices` },
      { '@type': 'ListItem', position: 3, name: 'Gas Price History', item: URL_ },
    ] },
  ]

  const card = (k: string, v: string, sub: string) => (
    <div key={k} className="bg-white rounded-xl border border-blue-100 shadow-sm p-4">
      <div className="text-xs uppercase tracking-wide text-gray-500">{k}</div>
      <div className="text-2xl font-bold text-blue-800">{v}</div>
      <div className="text-xs text-gray-500 mt-0.5">{sub}</div>
    </div>
  )

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <nav className="text-sm text-gray-500 mb-3" aria-label="Breadcrumb">
        <Link href="/" className="hover:text-blue-700">Home</Link> › <Link href="/gas-prices" className="hover:text-blue-700">Gas Prices by State</Link> › <span className="text-gray-700">History</span>
      </nav>
      <h1 className="text-3xl md:text-4xl font-heading font-bold text-gray-900 mb-3">Gas price history since {firstYear}</h1>
      <p className="text-lg text-gray-700 mb-6">
        The U.S. average price of regular gas every week since {prettyDate(weeks[0][0])}, from the U.S. Energy Information Administration.
        Gas averaged <strong>{usd2(lastFull.avg)} a gallon in {lastFull.year}</strong>{tenAgo ? <> against {usd2(tenAgo.avg)} ten years earlier</> : null}, and
        the latest week ({prettyDate(latest[0])}) is <strong>{usd2(latest[1])}</strong>.
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
        {card('Record high', usd2(high[1]), `week of ${prettyDate(high[0])}`)}
        {card('Highest year', usd2(topYear.avg), `${topYear.year} average`)}
        {card(`${current.year} so far`, usd2(current.avg), `${current.weeks} weeks`)}
        {card('Low since 2005', usd2(lowSince2005[1]), `week of ${prettyDate(lowSince2005[0])}`)}
      </div>

      <section className="mb-10 bg-white rounded-xl border border-blue-100 shadow-sm p-4 sm:p-5">
        <h2 className="text-xl font-heading font-bold text-gray-900 mb-1">Weekly gas and diesel prices since {firstYear}</h2>
        <p className="text-gray-600 mb-3 text-sm">
          U.S. average per gallon. <span className="inline-block w-3 h-0.5 align-middle bg-blue-600 mx-1" aria-hidden />regular gas
          <span className="inline-block w-3 h-0.5 align-middle bg-amber-600 mx-1 ml-3" aria-hidden />diesel (from {dweeks[0][0].slice(0, 4)})
        </p>
        <PriceChart series={weeks} series2={dweeks} marks={[{ date: high[0], label: `record ${usd2(high[1])}` }]} yearEvery={5} tickStep={1} ariaLabel={`Weekly U.S. regular gas and diesel prices, ${firstYear} to ${latest[0].slice(0, 4)}`} />
        <p className="text-xs text-gray-500 mt-2">Prices are what drivers paid at the time and are not adjusted for inflation. EIA did not collect weekly prices between December 10, 1990 and January 14, 1991.</p>
      </section>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-1">Average gas price by year</h2>
        <p className="text-gray-600 mb-3 text-sm">Simple average of the weekly U.S. prices in each year, newest first.</p>
        <div className="bg-white rounded-xl border border-blue-100 shadow-sm overflow-hidden">
          <table className="w-full text-[13px] sm:text-sm">
            <thead className="bg-blue-50 text-gray-700">
              <tr>
                <th className="text-left px-2 py-3 sm:p-3">Year</th>
                <th className="text-right px-2 py-3 sm:p-3">Regular gas</th>
                <th className="text-right px-2 py-3 sm:p-3">vs prior year</th>
                <th className="text-right px-2 py-3 sm:p-3 hidden sm:table-cell">Low week</th>
                <th className="text-right px-2 py-3 sm:p-3 hidden sm:table-cell">High week</th>
                <th className="text-right px-2 py-3 sm:p-3">Diesel</th>
              </tr>
            </thead>
            <tbody>
              {[...years].reverse().map((y) => {
                const prev = years.find((p) => p.year === y.year - 1)
                const chg = prev ? ((y.avg - prev.avg) / prev.avg) * 100 : null
                const d = dyears.get(y.year)
                const partial = y.weeks < 50
                return (
                  <tr key={y.year} className="border-t border-blue-50">
                    <td className="px-2 py-2.5 sm:p-3">{y.year}{partial ? <span className="text-gray-500">{y.year === current.year ? ' (to date)' : ' (partial)'}</span> : null}</td>
                    <td className="px-2 py-2.5 sm:p-3 text-right font-semibold">{usd2(y.avg)}</td>
                    <td className={`px-2 py-2.5 sm:p-3 text-right ${chg === null || (partialFirst && y.year === firstYear + 1) || Math.abs(chg) < 0.05 ? 'text-gray-500' : chg > 0 ? 'text-red-700' : 'text-green-700'}`}>
                      {chg === null || (partialFirst && y.year === firstYear + 1) ? 'n/a' : Math.abs(chg) < 0.05 ? '0.0%' : `${chg > 0 ? '+' : '−'}${Math.abs(chg).toFixed(1)}%`}
                    </td>
                    <td className="px-2 py-2.5 sm:p-3 text-right hidden sm:table-cell">{usd2(y.low[1])}</td>
                    <td className="px-2 py-2.5 sm:p-3 text-right hidden sm:table-cell">{usd2(y.high[1])}</td>
                    <td className="px-2 py-2.5 sm:p-3 text-right">{d && d.weeks >= 50 ? usd2(d.avg) : d ? <span className="text-gray-500">{usd2(d.avg)}*</span> : '-'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-gray-500 mt-2">
          {firstYear} starts on {prettyDate(weeks[0][0])} and diesel starts on {prettyDate(dweeks[0][0])} (* partial year). The change for {firstYear + 1} is left out because {firstYear} is a partial year.
          {' '}<a href="/gas-prices/history/gas-price-history.csv" className="underline font-medium">Download every week (CSV)</a>, free to reuse with a link to this page.
        </p>
      </section>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-3">Gas price history questions</h2>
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
        Source: U.S. Energy Information Administration weekly retail price series EMM_EPMR_PTE_NUS_DPG (regular gasoline) and EMD_EPD2D_PTE_NUS_DPG (diesel), updated every week.
        For this week&apos;s prices see <Link href="/gas-prices" className="underline">gas prices by state</Link> and <Link href="/diesel-prices" className="underline">diesel prices</Link>.
      </p>

      <EnergyLinks current="/gas-prices/history" />
    </div>
  )
}
