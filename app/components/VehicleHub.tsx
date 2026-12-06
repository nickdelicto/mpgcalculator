import Link from 'next/link'
import { BatteryCharging, Calculator, CarFront, DollarSign, Fuel, Gauge, HelpCircle, Leaf, Map as MapIcon, Scale, Zap } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import ToolsPromoSidebar from './ToolsPromoSidebar'
import VehicleFamilyLinks from './VehicleFamilyLinks'
import VehiclePageProducts, { type AmazonProduct } from './VehiclePageProducts'
import {
  KIND_LABEL, MILES_PER_YEAR, comb, driveShort, engineLabel, fmt, isElectricUnit, liveAnnualCost, phevElectricRange,
  transLabel, unitOf, usd, usd2, versionName,
  type HubCopy, type HubData, type HubFacts, type HubRow,
} from '../lib/vehicleHub'

const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000'

const n = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="bg-gray-700/60 p-4 rounded-lg min-w-0">
      <p className="text-gray-300 text-sm">{label}</p>
      <p className="text-2xl font-mono text-green-400 break-words">{value}</p>
      {note && <p className="text-gray-400 text-xs mt-1 break-words">{note}</p>}
    </div>
  )
}

function H2({ id, icon, children }: { id?: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <h2 id={id} className="text-2xl font-bold text-gray-800 mb-4 flex items-center gap-2 scroll-mt-24">
      {icon}
      <span>{children}</span>
    </h2>
  )
}

const P = ({ children }: { children: React.ReactNode }) => <p className="text-gray-600 leading-relaxed">{children}</p>

const th = 'px-3 py-2 text-left font-semibold text-gray-200 whitespace-nowrap'
const td = 'px-3 py-2 text-gray-100 whitespace-nowrap'

function VersionLink({ d, r }: { d: HubData; r: HubRow }) {
  const label = versionName(d, r)
  if (r.slug === d.group.hubSlug) return <span className="text-white">{label}</span>
  return (
    <Link href={`/vehicles/${r.slug}`} className="text-blue-300 hover:text-blue-200 underline-offset-2 hover:underline">
      {label}
    </Link>
  )
}

/** Unique (fuel, rating) rows for the cost table so a 20-row lineup doesn't repeat the same numbers. */
function costRows(rows: HubRow[]): HubRow[] {
  const seen = new Set<string>()
  const out: HubRow[] = []
  for (const r of rows) {
    const key = `${r.kind}|${r.fuelType1}|${comb(r)}|${n(r.combE) ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(r)
  }
  return out.slice(0, 8)
}

export default function VehicleHub({
  data: d,
  facts: f,
  copy,
  products,
}: {
  data: HubData
  facts: HubFacts
  copy: HubCopy
  products: AmazonProduct[]
}) {
  const { group, fullName, prices, cls } = d
  const short = `${group.make} ${group.familyName}`
  const b = f.best
  const unit = f.unit
  // Headline powertrain first (gas-based rows on a gas hub, EVs on an EV hub), then most efficient first
  const off = (r: HubRow) => (isElectricUnit(r.kind) === f.ev ? 0 : 1)
  const sorted = [...d.rows].sort((a, c) => off(a) - off(c) || comb(c) - comb(a))
  const hasRange = d.rows.some((r) => (r.kind === 'ev' && n(r.rangeMi)) || (r.kind === 'phev' && phevElectricRange(r)))
  const pageUrl = `${baseUrl}/vehicles/${group.hubSlug}`
  const prevYear = d.years.find((y) => y.year === group.year - 1) ?? null

  const schemas = [
    {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: baseUrl },
        { '@type': 'ListItem', position: 2, name: 'Vehicle MPG', item: `${baseUrl}/vehicles` },
        { '@type': 'ListItem', position: 3, name: fullName, item: pageUrl },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: copy.faq.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })),
    },
  ]

  const stats: { label: string; value: string; note?: string }[] = []
  stats.push({ label: f.ev ? 'Best efficiency' : 'Best combined MPG', value: `${fmt(comb(b))} ${unit}`, note: versionName(d, b) })
  stats.push({ label: 'City / highway', value: `${fmt(n(b.city08) ?? 0)} / ${fmt(n(b.highway08) ?? 0)}`, note: `${unit}, ${versionName(d, b)}` })
  if (f.ev && f.rangeBest) stats.push({ label: 'Longest EPA range', value: `${n(f.rangeBest.rangeMi)} mi`, note: versionName(d, f.rangeBest) })
  else if (f.phevs.length && phevElectricRange(f.phevs[0])) stats.push({ label: 'Electric range (plug-in)', value: `${phevElectricRange(f.phevs[0])} mi`, note: versionName(d, f.phevs[0]) })
  else stats.push({ label: 'EPA-rated versions', value: String(d.rows.length), note: f.kinds.map((k) => KIND_LABEL[k]).join(', ') })
  if (f.bestCost) stats.push({ label: f.ev ? 'Charging cost per year' : "Fuel cost per year, this week's prices", value: usd(f.bestCost), note: `${usd(f.bestCost / 12)} a month, ${MILES_PER_YEAR.toLocaleString('en-US')} mi/yr` })
  else if (n(b.fuelCost08)) stats.push({ label: 'EPA fuel cost per year', value: usd(n(b.fuelCost08)!), note: `${MILES_PER_YEAR.toLocaleString('en-US')} mi/yr` })

  return (
    <>
      <script id="vehicle-schema" type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schemas) }} />
      <div className="container mx-auto px-4 py-8 font-heading">
        <div className="flex flex-col lg:flex-row gap-8">
          <main className="lg:w-2/3 2xl:w-3/4 min-w-0 space-y-12">
            {/* Hero */}
            <div>
              <div className="relative bg-gradient-to-r from-blue-900 to-blue-800 rounded-xl p-6 overflow-hidden">
                <div className="absolute right-0 bottom-0 opacity-10 translate-x-1/4 pointer-events-none">
                  <CarFront size={180} />
                </div>
                <nav className="text-blue-300 text-sm mb-2 relative z-10" aria-label="Breadcrumb">
                  <Link href="/vehicles" className="hover:text-white">Vehicle MPG</Link>
                  <span className="mx-1">/</span>
                  <span>{group.year} {group.make}</span>
                </nav>
                <h1 className="text-3xl font-bold text-white mb-2 relative z-10">{copy.h1}</h1>
                <p className="text-blue-200 relative z-10">{copy.subtitle}</p>
                <div className="mt-3 flex flex-wrap gap-2 relative z-10">
                  {f.kinds.map((k) => (
                    <span
                      key={k}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-semibold ${k === 'ev' || k === 'phev' ? 'bg-green-500/20 text-green-200 border border-green-400/40' : 'bg-blue-500/20 text-blue-100 border border-blue-300/40'}`}
                    >
                      {k === 'ev' || k === 'phev' ? <BatteryCharging className="h-4 w-4" /> : null}
                      {KIND_LABEL[k]}
                    </span>
                  ))}
                  <span className="inline-flex items-center rounded-full px-3 py-1 text-sm text-blue-100 border border-blue-300/40">
                    {d.rows.length} EPA-rated {d.rows.length === 1 ? 'version' : 'versions'}
                  </span>
                </div>
              </div>

              <Card className="bg-gray-800 border-gray-700 mt-6">
                <CardContent className="pt-6">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {stats.map((s) => (
                      <Stat key={s.label} {...s} />
                    ))}
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Summary + verdict */}
            <section>
              <H2 icon={<Gauge className="h-6 w-6 text-blue-500" />}>
                {f.ev ? `How far does the ${fullName} go?` : `How good is the ${fullName} on gas?`}
              </H2>
              <div className="space-y-4">
                {copy.summary.map((s, i) => (
                  <P key={i}>{s}</P>
                ))}
                <div className="rounded-lg border border-blue-200 bg-blue-50 p-4">
                  <p className="text-sm font-semibold uppercase tracking-wide text-blue-800 mb-1">Our verdict</p>
                  <p className="text-gray-800">{copy.verdict}</p>
                </div>
              </div>
            </section>

            {/* All versions */}
            <section id="versions">
              <H2 icon={<CarFront className="h-6 w-6 text-blue-500" />}>
                {f.ev ? `${fullName} range and MPGe by version` : `${fullName} MPG by version`}
              </H2>
              <P>
                Every {fullName} the EPA has rated, sorted from most to least efficient. City, highway and combined figures are in{' '}
                {f.ev ? 'MPGe (miles per gallon equivalent)' : 'miles per gallon'}
                {f.kinds.includes('phev') ? '; plug-in hybrids show their gas-only MPG and electric range' : ''}. Click a version for its full EPA data.
              </P>
              <div className="mt-4 overflow-x-auto rounded-lg border border-gray-700 bg-gray-800 max-w-full">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-900/60">
                    <tr>
                      <th className={th}>Version</th>
                      <th className={th}>Type</th>
                      <th className={th}>Drive</th>
                      <th className={th}>{f.ev ? 'Motor' : 'Engine'}</th>
                      <th className={th}>Transmission</th>
                      <th className={th}>City</th>
                      <th className={th}>Hwy</th>
                      <th className={th}>Combined</th>
                      {hasRange && <th className={th}>Range</th>}
                      <th className={th}>EPA cost/yr</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-700">
                    {sorted.map((r, i) => {
                      const u = unitOf(r.kind)
                      const range = r.kind === 'ev' ? n(r.rangeMi) : r.kind === 'phev' ? phevElectricRange(r) : null
                      return (
                        <tr key={`${r.id ?? i}`} className={r === b ? 'bg-green-900/20' : undefined}>
                          <td className={td}><VersionLink d={d} r={r} /></td>
                          <td className={td}>{KIND_LABEL[r.kind]}</td>
                          <td className={td}>{driveShort(r.drive)}</td>
                          <td className={td}>{engineLabel(r)}</td>
                          <td className={td}>{transLabel(r.trany)}</td>
                          <td className={td}>{fmt(n(r.city08) ?? 0)}</td>
                          <td className={td}>{fmt(n(r.highway08) ?? 0)}</td>
                          <td className={`${td} font-semibold text-green-300`}>
                            {fmt(comb(r))} {u}
                            {r.kind === 'phev' && n(r.combA08) ? <span className="text-gray-400 font-normal"> ({fmt(n(r.combA08)!)} MPGe on electricity)</span> : null}
                          </td>
                          {hasRange && <td className={td}>{range ? `${range} mi${r.kind === 'phev' ? ' electric' : ''}` : 'n/a'}</td>}
                          <td className={td}>{n(r.fuelCost08) ? usd(n(r.fuelCost08)!) : 'n/a'}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-gray-500 text-xs mt-2">
                Source: U.S. EPA and DOE fuel economy ratings. EPA cost assumes {MILES_PER_YEAR.toLocaleString('en-US')} miles a year (55% city) at the fuel prices EPA used when it rated the vehicle.
              </p>
            </section>

            {copy.hybridSection && (
              <section id="hybrid">
                <H2 icon={<Leaf className="h-6 w-6 text-green-600" />}>
                  {f.gasOnly.length ? `${fullName} Hybrid MPG` : `${fullName} hybrid fuel economy`}
                </H2>
                <div className="space-y-3">
                  {copy.hybridSection.map((s, i) => (
                    <P key={i}>{s}</P>
                  ))}
                </div>
              </section>
            )}

            {copy.phevSection && (
              <section id="plug-in-hybrid">
                <H2 icon={<Zap className="h-6 w-6 text-green-600" />}>{fullName} plug-in hybrid range</H2>
                <div className="space-y-3">
                  {copy.phevSection.map((s, i) => (
                    <P key={i}>{s}</P>
                  ))}
                </div>
              </section>
            )}

            {copy.evSection && (
              <section id="range">
                <H2 icon={<BatteryCharging className="h-6 w-6 text-green-600" />}>{fullName} range and charging</H2>
                <div className="space-y-3">
                  {copy.evSection.map((s, i) => (
                    <P key={i}>{s}</P>
                  ))}
                  <P>
                    See what charging costs at your own electricity rate with the{' '}
                    <Link href="/ev-charging-cost-calculator" className="text-blue-600 underline">EV charging cost calculator</Link>
                    , or compare an EV with a gas car in the <Link href="/fuel-savings-calculator" className="text-blue-600 underline">fuel savings calculator</Link>.
                  </P>
                </div>
              </section>
            )}

            {/* Cost to drive */}
            <section id="cost">
              <H2 icon={<DollarSign className="h-6 w-6 text-green-600" />}>What it costs to drive the {fullName}</H2>
              <P>{copy.costIntro}</P>
              <div className="mt-4 overflow-x-auto rounded-lg border border-gray-700 bg-gray-800 max-w-full">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-900/60">
                    <tr>
                      <th className={th}>Version</th>
                      <th className={th}>Per mile</th>
                      <th className={th}>Per 1,000 miles</th>
                      <th className={th}>500-mile road trip</th>
                      <th className={th}>Per year</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-700">
                    {costRows(sorted).map((r, i) => {
                      const live = liveAnnualCost(r, prices)
                      const epa = n(r.fuelCost08)
                      const year = live ?? epa
                      const perMile = year ? year / MILES_PER_YEAR : null
                      return (
                        <tr key={`${r.id ?? i}`}>
                          <td className={td}>
                            <VersionLink d={d} r={r} />
                            <span className="text-gray-400"> ({fmt(comb(r))} {unitOf(r.kind)})</span>
                          </td>
                          <td className={td}>{perMile ? `${(perMile * 100).toFixed(1)}¢` : 'n/a'}</td>
                          <td className={td}>{perMile ? usd(perMile * 1000) : 'n/a'}</td>
                          <td className={td}>{perMile ? usd2(perMile * 500) : 'n/a'}</td>
                          <td className={td}>
                            {year ? usd(year) : 'n/a'}
                            {!live && epa ? <span className="text-gray-400"> (EPA)</span> : null}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-gray-600 mt-3">
                Planning a drive? The <Link href="/road-trip-cost-calculator" className="text-blue-600 underline">road trip cost calculator</Link> maps your route and prices the fuel with your car&apos;s MPG.{' '}
                {f.ev ? null : (
                  <>
                    Check <Link href="/gas-prices" className="text-blue-600 underline">gas prices by state</Link> to see how your local price changes these numbers.
                  </>
                )}
              </p>
            </section>

            {/* Comparisons */}
            {(copy.compareSection.length > 0 || (cls && cls.top.length > 1)) && (
              <section id="compare">
                <H2 icon={<Scale className="h-6 w-6 text-blue-500" />}>How the {fullName} compares</H2>
                <div className="space-y-3">
                  {copy.compareSection.map((s, i) => (
                    <P key={i}>{s}</P>
                  ))}
                </div>
                {cls && cls.top.length > 1 && (
                  <div className="mt-4">
                    <h3 className="text-lg font-semibold text-gray-800 mb-2">
                      {f.ev ? `Longest-range ${group.year} electric ${cls.label}` : `Most fuel-efficient ${group.year} ${cls.label}`}
                    </h3>
                    <ol className="grid sm:grid-cols-2 gap-2">
                      {cls.top.map((x, i) => {
                        const self = x.group.hubSlug === group.hubSlug
                        const metric = f.ev ? (x.range ? `${x.range} mi` : `${fmt(x.best)} MPGe`) : `${fmt(x.best)} MPG`
                        return (
                          <li key={x.group.hubSlug} className={`rounded-lg border px-3 py-2 ${self ? 'border-blue-500 bg-blue-50' : 'border-gray-300'}`}>
                            <span className="text-gray-500 mr-1">{i + 1}.</span>
                            {self ? (
                              <span className="font-semibold text-gray-800">{group.year} {x.group.make} {x.group.familyName}</span>
                            ) : (
                              <Link href={`/vehicles/${x.group.hubSlug}`} className="text-blue-600 hover:underline">
                                {group.year} {x.group.make} {x.group.familyName}
                              </Link>
                            )}
                            <span className="text-gray-600"> {metric}</span>
                          </li>
                        )
                      })}
                    </ol>
                    {cls.rank && cls.rank > cls.top.length && (
                      <p className="text-gray-600 text-sm mt-2">
                        The {short} ranks #{cls.rank} of {cls.ranked} in this class.
                      </p>
                    )}
                  </div>
                )}
                {(prevYear || d.next) && (
                  <p className="text-gray-600 mt-4">
                    {prevYear && (
                      <>
                        See the <Link href={`/vehicles/${prevYear.hubSlug}`} className="text-blue-600 underline">{prevYear.year} {prevYear.make} {prevYear.familyName} MPG</Link>
                        {d.next ? ' or ' : '.'}
                      </>
                    )}
                    {d.next && (
                      <>
                        {prevYear ? 'the ' : 'See the '}
                        <Link href={`/vehicles/${d.next.hubSlug}`} className="text-blue-600 underline">{d.next.year} {d.next.make} {d.next.familyName} MPG</Link>.
                      </>
                    )}
                  </p>
                )}
              </section>
            )}

            {/* Emissions */}
            <section id="emissions">
              <H2 icon={<Leaf className="h-6 w-6 text-green-600" />}>Emissions and EPA scores</H2>
              <P>
                Tailpipe CO2 per mile and the EPA&apos;s 1 to 10 scores (10 is best). The 5-year figure is the EPA&apos;s estimate of fuel savings or extra spending compared with the average new vehicle.
              </P>
              <div className="mt-4 overflow-x-auto rounded-lg border border-gray-700 bg-gray-800 max-w-full">
                <table className="min-w-full text-sm">
                  <thead className="bg-gray-900/60">
                    <tr>
                      <th className={th}>Version</th>
                      <th className={th}>Fuel</th>
                      <th className={th}>CO2 g/mi</th>
                      <th className={th}>Greenhouse gas score</th>
                      <th className={th}>Fuel economy score</th>
                      <th className={th}>5 years vs average car</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-700">
                    {sorted.map((r, i) => {
                      const ss = n(r.youSaveSpend)
                      return (
                        <tr key={`${r.id ?? i}`}>
                          <td className={td}><VersionLink d={d} r={r} /></td>
                          <td className={td}>{r.fuelType2 ? `${r.fuelType1} or ${r.fuelType2}` : r.fuelType1}</td>
                          <td className={td}>{n(r.co2) !== null ? n(r.co2) : 'n/a'}</td>
                          <td className={td}>{n(r.ghgScore) ? `${n(r.ghgScore)}/10` : 'n/a'}</td>
                          <td className={td}>{n(r.feScore) && n(r.feScore)! > 0 ? `${n(r.feScore)}/10` : 'n/a'}</td>
                          <td className={td}>{ss === null || ss === 0 ? 'n/a' : ss > 0 ? `saves ${usd(ss)}` : `spends ${usd(-ss)} more`}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* FAQ */}
            <section id="faq">
              <H2 icon={<HelpCircle className="h-6 w-6 text-blue-500" />}>{fullName} questions</H2>
              <div className="space-y-5">
                {copy.faq.map((x) => (
                  <div key={x.q}>
                    <h3 className="text-lg font-semibold text-gray-800 mb-1">{x.q}</h3>
                    <P>{x.a}</P>
                  </div>
                ))}
              </div>
            </section>

            <VehiclePageProducts title="Recommended*" products={products.slice(0, 3)} />

            <VehicleFamilyLinks currentSlug={group.hubSlug} group={group} years={d.years} />

            {/* Calculators */}
            <section>
              <H2 icon={<Calculator className="h-6 w-6 text-blue-500" />}>Run the numbers for your own driving</H2>
              <div className="grid sm:grid-cols-2 gap-4">
                <Link href="/fuel-savings-calculator" className="block rounded-lg border border-gray-300 p-4 hover:border-blue-500">
                  <p className="font-semibold text-gray-800 flex items-center gap-2"><DollarSign className="h-5 w-5 text-green-600" />Fuel savings calculator</p>
                  <p className="text-gray-600 text-sm mt-1">Compare the {short} with your current car and see the yearly difference.</p>
                </Link>
                <Link href="/road-trip-cost-calculator" className="block rounded-lg border border-gray-300 p-4 hover:border-blue-500">
                  <p className="font-semibold text-gray-800 flex items-center gap-2"><MapIcon className="h-5 w-5 text-blue-600" />Road trip cost calculator</p>
                  <p className="text-gray-600 text-sm mt-1">Map a route and price the fuel or charging for the whole trip.</p>
                </Link>
                {f.evs.length || f.phevs.length ? (
                  <Link href="/ev-charging-cost-calculator" className="block rounded-lg border border-gray-300 p-4 hover:border-blue-500">
                    <p className="font-semibold text-gray-800 flex items-center gap-2"><Zap className="h-5 w-5 text-green-600" />EV charging cost calculator</p>
                    <p className="text-gray-600 text-sm mt-1">Charging cost at your state&apos;s electricity rate.</p>
                  </Link>
                ) : (
                  <Link href="/gas-prices" className="block rounded-lg border border-gray-300 p-4 hover:border-blue-500">
                    <p className="font-semibold text-gray-800 flex items-center gap-2"><Fuel className="h-5 w-5 text-orange-500" />Gas prices by state</p>
                    <p className="text-gray-600 text-sm mt-1">This week&apos;s average price where you live.</p>
                  </Link>
                )}
                <Link href="/fuel-economy-compare" className="block rounded-lg border border-gray-300 p-4 hover:border-blue-500">
                  <p className="font-semibold text-gray-800 flex items-center gap-2"><Scale className="h-5 w-5 text-blue-600" />Compare fuel economy</p>
                  <p className="text-gray-600 text-sm mt-1">Put the {short} side by side with any other car.</p>
                </Link>
              </div>
            </section>
          </main>

          <ToolsPromoSidebar width="lg:w-1/3 2xl:w-1/4" className="hidden lg:block" />
        </div>
      </div>
    </>
  )
}
