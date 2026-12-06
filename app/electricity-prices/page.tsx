import { Metadata } from 'next'
import Link from 'next/link'
import StateTileMap from '../components/StateTileMap'
import SortableStateTable from '../components/SortableStateTable'
import EnergyLinks from '../components/EnergyLinks'
import { SITE } from '../road-trip-cost/lib'
import { getElectricBills, getElecMonthly } from '../lib/fuelData'
import { STATE_LIST } from '../gas-prices/lib'

export const revalidate = 86400
const URL_ = `${SITE}/electricity-prices`
const d2 = (n: number) => `$${n.toFixed(2)}`
const d0 = (n: number) => `$${Math.round(n)}`
const c2 = (n: number) => `${n.toFixed(2)}¢`

export async function generateMetadata(): Promise<Metadata> {
  const b = getElectricBills()
  const title = 'Average Electric Bill by State and Electricity Rates per kWh'
  const description = `The average U.S. electric bill was ${d2(b.states.US.bill)} a month in ${b.year} for ${Math.round(b.states.US.kwh)} kWh. Compare average monthly electric bills, usage and electricity rates in every state, from EIA data.`
  return { title, description, alternates: { canonical: URL_ }, openGraph: { title, description, url: URL_, type: 'website', siteName: 'MPGCalculator.net' } }
}

export default function ElectricityPricesPage() {
  const bills = getElectricBills()
  const monthly = getElecMonthly()
  const us = bills.states.US
  const usPrev = bills.prevStates.US
  const rows = STATE_LIST.map((s) => {
    const b = bills.states[s.ab]
    const now = monthly.centsPerKwh[s.ab] ?? monthly.centsPerKwh.US
    const prev = monthly.prevCentsPerKwh?.[s.ab] ?? null
    return { ...s, b, prevBill: bills.prevStates[s.ab]?.bill ?? null, now, prev, billAtNow: (b.kwh * now) / 100 }
  })
  const byBill = [...rows].sort((a, b) => b.b.bill - a.b.bill)
  const byRate = [...rows].sort((a, b) => b.now - a.now)
  const byUse = [...rows].sort((a, b) => b.b.kwh - a.b.kwh)
  const rising = rows.filter((r) => r.prev !== null && r.now > r.prev).length
  const usNow = monthly.centsPerKwh.US, usPrevMonth = monthly.prevCentsPerKwh?.US ?? null
  const billChangePct = ((us.bill - usPrev.bill) / usPrev.bill) * 100

  const faqs = [
    { q: 'What is the average electric bill per month?', a: `The average U.S. household paid ${d2(us.bill)} a month for electricity in ${bills.year}, using ${Math.round(us.kwh)} kWh at an average ${c2(us.cents)} per kWh (EIA). That is ${billChangePct >= 0 ? 'up' : 'down'} ${Math.abs(billChangePct).toFixed(1)}% from ${d2(usPrev.bill)} in ${bills.prevYear}.` },
    { q: 'Which state has the highest electric bills?', a: `${byBill[0].name} had the highest average bill at ${d2(byBill[0].b.bill)} a month in ${bills.year}, followed by ${byBill[1].name} (${d2(byBill[1].b.bill)}) and ${byBill[2].name} (${d2(byBill[2].b.bill)}). ${byBill[byBill.length - 1].name} had the lowest at ${d2(byBill[byBill.length - 1].b.bill)}.` },
    { q: 'Which state has the most expensive electricity?', a: `In ${monthly.period}, ${byRate[0].name} had the highest average home electricity price at ${c2(byRate[0].now)} per kWh and ${byRate[byRate.length - 1].name} the lowest at ${c2(byRate[byRate.length - 1].now)} (EIA). The U.S. average was ${c2(usNow)}.` },
    { q: 'Why are electric bills higher in some states with cheap electricity?', a: `Bills depend on how much power homes use as well as the rate. Homes in ${byUse[0].name} used the most, ${Math.round(byUse[0].b.kwh).toLocaleString('en-US')} kWh a month, mostly for air conditioning and electric heat, while homes in ${byUse[byUse.length - 1].name} used ${Math.round(byUse[byUse.length - 1].b.kwh)} kWh. A low rate times high usage can still add up to a big bill.` },
    { q: 'Are electricity rates going up?', a: `In ${monthly.period} the U.S. average home price was ${c2(usNow)} per kWh${usPrevMonth !== null && monthly.prevPeriod ? `, compared with ${c2(usPrevMonth)} in ${monthly.prevPeriod}` : ''}. Rates were higher than a year earlier in ${rising} of ${rows.length} states and DC.` },
  ]
  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
    {
      '@context': 'https://schema.org', '@type': 'Dataset',
      name: `Average residential electric bill, usage and price by state, ${bills.year}`,
      description: `Average monthly residential electricity bill, consumption (kWh) and price (cents per kWh) for the 50 states and DC in ${bills.year} from EIA-861, plus the latest monthly residential price (${monthly.period}).`,
      url: URL_, license: 'https://creativecommons.org/licenses/by/4.0/', isAccessibleForFree: true,
      creator: { '@type': 'Organization', name: 'MPGCalculator.net', url: SITE },
      isBasedOn: [bills.sourceUrl, monthly.sourceUrl],
      spatialCoverage: { '@type': 'Place', name: 'United States' }, temporalCoverage: String(bills.year),
      variableMeasured: ['Average monthly residential bill (USD)', 'Average monthly residential consumption (kWh)', 'Average residential price (cents per kWh)'],
    },
  ]

  const stat = (k: string, v: string, sub: string) => (
    <div key={k} className="bg-white rounded-xl border border-blue-100 shadow-sm p-4">
      <div className="text-xs uppercase tracking-wide text-gray-500">{k}</div>
      <div className="text-2xl font-bold text-blue-800">{v}</div>
      <div className="text-xs text-gray-500 mt-0.5">{sub}</div>
    </div>
  )

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <h1 className="text-3xl md:text-4xl font-heading font-bold text-gray-900 mb-3">Average electric bill by state</h1>
      <p className="text-lg text-gray-700 mb-6">
        The average American home paid <strong>{d2(us.bill)} a month</strong> for electricity in {bills.year}, for {Math.round(us.kwh)} kWh at {c2(us.cents)} per kWh.
        Bills ran from {d2(byBill[byBill.length - 1].b.bill)} in {byBill[byBill.length - 1].name} to {d2(byBill[0].b.bill)} in {byBill[0].name}.
        The latest monthly average electricity rate is <strong>{c2(usNow)} per kWh</strong> ({monthly.period}).
      </p>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
        {stat('Average bill', d2(us.bill), `a month, ${bills.year}`)}
        {stat('Average use', `${Math.round(us.kwh)} kWh`, `a month, ${bills.year}`)}
        {stat('Rate now', c2(usNow), `per kWh, ${monthly.period}`)}
        {stat(`vs ${bills.prevYear}`, `${billChangePct >= 0 ? '+' : '−'}${Math.abs(billChangePct).toFixed(1)}%`, `bill was ${d2(usPrev.bill)}`)}
      </div>

      <section className="mb-10 bg-white rounded-xl border border-blue-100 shadow-sm p-4 sm:p-5">
        <h2 className="text-xl font-heading font-bold text-gray-900 mb-1">Electric bill map</h2>
        <p className="text-gray-600 mb-4 text-sm">Average monthly residential electric bill by state, {bills.year}. Darker means higher bills. Tap a state for its gas, charging and energy costs.</p>
        <StateTileMap
          caption={`Map of average monthly electric bills by state, ${bills.year}`}
          legendFormat={d0}
          items={rows.map((r) => ({ ab: r.ab, name: r.name, value: r.b.bill, short: d0(r.b.bill), label: `${r.name}: ${d2(r.b.bill)} a month, ${Math.round(r.b.kwh)} kWh at ${c2(r.b.cents)}`, href: `/gas-prices/${r.slug}` }))}
        />
      </section>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-1">Average monthly electric bill and usage by state</h2>
        <p className="text-gray-600 mb-3 text-sm">Residential customers. Tap a column to sort.</p>
        <SortableStateTable
          caption={`Average electric bill, usage and electricity rate by state, ${bills.year}`}
          cols={[
            { key: 'bill', label: `Bill ${bills.year}` },
            { key: 'kwh', label: 'kWh a month' },
            { key: 'rate', label: `Rate ${bills.year}`, hideMobile: true },
            { key: 'now', label: 'Rate now' },
            { key: 'est', label: 'Bill at rate now', hideMobile: true },
          ]}
          rows={rows.map((r) => ({
            name: r.name,
            href: `/gas-prices/${r.slug}`,
            cells: {
              bill: { v: r.b.bill, text: d2(r.b.bill), className: 'font-semibold' },
              kwh: { v: r.b.kwh, text: Math.round(r.b.kwh).toLocaleString('en-US') },
              rate: { v: r.b.cents, text: c2(r.b.cents) },
              now: { v: r.now, text: c2(r.now) },
              est: { v: r.billAtNow, text: d2(r.billAtNow) },
            },
          }))}
        />
        <p className="text-xs text-gray-500 mt-2">
          Bill, kWh and {bills.year} rate: EIA-861 annual data, average monthly bill for residential customers (released {bills.released}). Rate now: EIA Electric Power Monthly, average residential price, {monthly.period}.
          Bill at rate now is our estimate: the state&apos;s {bills.year} monthly use times the latest rate. Monthly rates are seasonal, so summer and winter months differ.
        </p>
      </section>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-2">Electricity rates by state</h2>
        <p className="text-gray-700 mb-3">
          Home electricity is most expensive in {byRate[0].name} ({c2(byRate[0].now)} per kWh), {byRate[1].name} ({c2(byRate[1].now)}) and {byRate[2].name} ({c2(byRate[2].now)}),
          and cheapest in {byRate[byRate.length - 1].name} ({c2(byRate[byRate.length - 1].now)}), {byRate[byRate.length - 2].name} ({c2(byRate[byRate.length - 2].now)}) and {byRate[byRate.length - 3].name} ({c2(byRate[byRate.length - 3].now)}).
          {monthly.prevPeriod ? <> Compared with {monthly.prevPeriod}, rates were up in {rising} states and down or flat in {rows.length - rising}.</> : null}
        </p>
        <p className="text-gray-700">
          Rates explain only part of the bill. {byUse[0].name} homes used {Math.round(byUse[0].b.kwh).toLocaleString('en-US')} kWh a month on average, about {(byUse[0].b.kwh / byUse[byUse.length - 1].b.kwh).toFixed(1)} times as much as homes in {byUse[byUse.length - 1].name}.
          Hot summers, electric heating and larger homes push usage up across the South. To see where your own power goes, try the <Link href="/electricity-cost-calculator" className="text-blue-700 underline">electricity cost calculator</Link>.
        </p>
      </section>

      <section className="mb-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-3">Electric bill questions</h2>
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
        Sources: U.S. Energy Information Administration, <a href={bills.sourceUrl} className="underline" rel="noopener">Form EIA-861 annual data</a> ({bills.year}, average monthly bill, residential) and{' '}
        <a href={monthly.sourceUrl} className="underline" rel="noopener">Electric Power Monthly table 5.6.A</a> ({monthly.period}). Thinking about an EV? See the <Link href="/ev-charging-cost-calculator" className="underline">cost to charge an electric car</Link> in each state.
      </p>

      <EnergyLinks current="/electricity-prices" />
    </div>
  )
}
