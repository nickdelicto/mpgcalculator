import { Metadata } from 'next'
import Link from 'next/link'
import ElectricityCostCalculator from '../components/ElectricityCostCalculator'
import EnergyLinks from '../components/EnergyLinks'
import { SITE } from '../road-trip-cost/lib'
import { getElectricBills, getElecMonthly } from '../lib/fuelData'
import { STATE_LIST } from '../gas-prices/lib'

export const revalidate = 86400
const URL_ = `${SITE}/electricity-cost-calculator`

export const metadata: Metadata = {
  title: 'Electricity Cost Calculator and kWh Calculator for Any Appliance',
  description: 'Work out how many kWh an appliance uses and what it costs to run per day, month and year at your state’s electricity price. Includes common appliance wattages and a monthly electric bill estimate.',
  alternates: { canonical: URL_ },
  openGraph: { title: 'Electricity Cost Calculator', description: 'kWh and running cost for any appliance at your state’s electricity price.', url: URL_, type: 'website', siteName: 'MPGCalculator.net' },
}

export default function ElectricityCostCalculatorPage() {
  const bills = getElectricBills()
  const monthly = getElecMonthly()
  const states = STATE_LIST.map((s) => ({
    ab: s.ab,
    name: s.name,
    cents: monthly.centsPerKwh[s.ab] ?? monthly.centsPerKwh.US,
    kwh: bills.states[s.ab].kwh,
    bill: bills.states[s.ab].bill,
  }))
  const us = { ab: 'US', name: 'the U.S.', cents: monthly.centsPerKwh.US, kwh: bills.states.US.kwh, bill: bills.states.US.bill }
  const c = us.cents / 100
  const heater = 1.5 * 6 * 30 * c
  const fridge = 0.06 * 24 * 30 * c

  const faqs = [
    { q: 'How do I calculate kWh?', a: 'Multiply the appliance’s watts by the hours it runs, then divide by 1,000. A 1,500 watt space heater running for 4 hours uses 1,500 × 4 ÷ 1,000 = 6 kWh.' },
    { q: 'How do I calculate the cost of electricity?', a: `Multiply the kWh by your price per kWh. At the U.S. average residential price of ${us.cents.toFixed(2)}¢ per kWh (EIA, ${monthly.period}), 6 kWh costs about $${(6 * c).toFixed(2)}.` },
    { q: 'How much does it cost to run a space heater?', a: `A 1,500 watt space heater running 6 hours a day for a month uses 270 kWh, about $${heater.toFixed(0)} at the U.S. average price. In a high price state it can be double that.` },
    { q: 'How much electricity does a refrigerator use?', a: `A modern refrigerator averages around 40 to 60 watts over a day because the compressor cycles on and off. At 60 watts that is about 43 kWh a month, or $${fridge.toFixed(2)} at the U.S. average price.` },
    { q: 'What is the average electric bill per month?', a: `The average U.S. home used ${Math.round(us.kwh)} kWh a month and paid $${us.bill.toFixed(2)} in ${bills.year}, according to the EIA. See every state on the average electric bill by state page.` },
  ]
  const jsonLd = [
    { '@context': 'https://schema.org', '@type': 'WebApplication', name: 'Electricity Cost Calculator', url: URL_, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' } },
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
  ]

  return (
    <div className="container mx-auto px-4 py-8 max-w-4xl">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <h1 className="text-3xl md:text-4xl font-heading font-bold text-gray-900 mb-3">Electricity cost calculator</h1>
      <p className="text-lg text-gray-700 mb-6">
        Find out how many kWh an appliance uses and what it costs to run. Pick your state to use its average home electricity price from the U.S. Energy Information Administration,
        or type in the rate from your own bill.
      </p>

      <ElectricityCostCalculator states={states} us={us} period={monthly.period} billYear={bills.year} />

      <section className="mt-10 leading-relaxed text-gray-900">
        <h2 className="text-2xl font-heading font-bold mb-2">How the kWh calculator works</h2>
        <p className="mb-2"><strong>kWh = watts × hours used ÷ 1,000.</strong> <strong>Cost = kWh × price per kWh.</strong></p>
        <p className="mb-2">
          A kilowatt hour is 1,000 watts used for one hour. A 100 watt TV on for 10 hours uses 1 kWh; a 1,500 watt space heater uses the same in 40 minutes.
          That is why anything that heats or cools (space heaters, dryers, water heaters, air conditioners) dominates most electric bills, while lights and chargers barely register.
        </p>
        <p>
          The wattage printed on an appliance is its maximum. Fridges, freezers and air conditioners cycle on and off, so their real average is lower. For the most accurate number, a plug-in
          power meter shows exactly what a device draws.
        </p>
      </section>

      <section className="mt-10">
        <h2 className="text-2xl font-heading font-bold text-gray-900 mb-3">Electricity questions</h2>
        <div className="space-y-3">
          {faqs.map((f) => (
            <details key={f.q} className="bg-white rounded-xl border border-blue-100 p-4 shadow-sm" open>
              <summary className="font-semibold text-gray-900 cursor-pointer">{f.q}</summary>
              <p className="text-gray-700 mt-2">{f.a}</p>
            </details>
          ))}
        </div>
      </section>

      <p className="text-xs text-gray-500 mt-8">
        Rates: EIA Electric Power Monthly, average residential price by state, {monthly.period}. Monthly use and bills: EIA-861 annual data for {bills.year}.
        Charging an electric car? Use the <Link href="/ev-charging-cost-calculator" className="underline">EV charging cost calculator</Link>.
      </p>

      <EnergyLinks current="/electricity-cost-calculator" />
    </div>
  )
}
