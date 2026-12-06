import Link from 'next/link'

const LINKS = [
  { href: '/gas-prices', title: 'Gas prices by state', text: 'This week’s regular gas price in every state, with a map' },
  { href: '/diesel-prices', title: 'Diesel prices', text: 'National average diesel and diesel by region' },
  { href: '/gas-prices/history', title: 'Gas price history', text: 'Every week since 1990 and the average for each year' },
  { href: '/electricity-prices', title: 'Average electric bill by state', text: 'Electricity rates, monthly usage and bills' },
  { href: '/electricity-cost-calculator', title: 'Electricity cost calculator', text: 'What an appliance costs to run, in kWh and dollars' },
  { href: '/ev-charging-cost-calculator', title: 'EV charging cost calculator', text: 'Cost to charge an electric car in your state' },
]

// Cross-links between the energy price pages (the current page is left out)
export default function EnergyLinks({ current }: { current: string }) {
  return (
    <section className="mt-12">
      <h2 className="text-2xl font-heading font-bold text-gray-900 mb-3">More energy prices and calculators</h2>
      <div className="grid sm:grid-cols-2 gap-3">
        {LINKS.filter((l) => l.href !== current).map((l) => (
          <Link key={l.href} href={l.href} className="block bg-white rounded-xl border border-blue-100 p-4 shadow-sm hover:border-blue-400">
            <span className="block text-blue-800 font-semibold">{l.title}</span>
            <span className="block text-sm text-gray-600 mt-0.5">{l.text}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}
