import Link from 'next/link'
import { CarFront } from 'lucide-react'
import { getVehicleIndex, type FamilyGroup } from '../lib/vehicleIndexing'

/** How many of the newest model years to list (the newest is often still filling up early in the season). */
const YEARS_SHOWN = 2

/**
 * Server-rendered, crawlable lists of the newest model years' model-year hub
 * pages (/vehicles/2026-toyota-rav4-mpg), grouped by make. Renders nothing if the vehicle index is
 * unavailable.
 */
export default async function VehicleDirectoryLinks() {
  const index = await getVehicleIndex()
  if (!index) return null

  const years = [...new Set(index.groups.filter((g) => g.indexable).map((g) => g.year))]
    .sort((a, b) => b - a)
    .slice(0, YEARS_SHOWN)
  if (years.length === 0) return null

  return (
    <>
      {years.map((year) => {
        const byMake = new Map<string, FamilyGroup[]>()
        for (const g of index.groups) {
          if (g.year !== year || !g.indexable) continue
          let list = byMake.get(g.make)
          if (!list) byMake.set(g.make, (list = []))
          list.push(g)
        }
        const makes = [...byMake.keys()].sort((a, b) => a.localeCompare(b))
        return (
          <section key={year} className="bg-gray-800 rounded-2xl p-8 border border-gray-700 mt-12">
            <h2 className="text-2xl font-bold text-white mb-2 font-heading flex items-center gap-2">
              <CarFront className="h-6 w-6 text-blue-400" />
              {year} Model MPG by Make
            </h2>
            <p className="text-gray-400 mb-6 font-heading">
              Official EPA fuel economy for {year} models
              {year === index.newestYear && years.length > 1 ? ' rated so far (EPA adds new models through the year)' : ''}.
              Each page compares every version of the model, its fuel cost and the previous model year.
            </p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {makes.map((make) => (
                <div key={make}>
                  <h3 className="text-lg font-semibold text-white mb-2">{year} {make}</h3>
                  <ul className="space-y-1">
                    {byMake
                      .get(make)!
                      .sort((a, b) => a.familyName.localeCompare(b.familyName))
                      .map((g) => (
                        <li key={g.hubSlug}>
                          <Link
                            href={`/vehicles/${g.hubSlug}`}
                            className="text-blue-400 hover:text-blue-300 transition-colors"
                          >
                            {year} {make} {g.familyName}
                          </Link>
                        </li>
                      ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </>
  )
}
