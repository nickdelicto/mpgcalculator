import { NextResponse } from 'next/server'
import { Pool } from 'pg'

const pool = new Pool({
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  password: process.env.DB_PASSWORD,
  port: parseInt(process.env.DB_PORT || '5432'),
  max: 20,
  idleTimeoutMillis: 30000
})

export const dynamic = 'force-dynamic'
export const revalidate = 0

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const make = searchParams.get('make')
  const model = searchParams.get('model')
  const year = searchParams.get('year')


  if (!make || !model || !year) {
    return NextResponse.json(
      { error: 'Make, model, and year parameters are required' },
      { status: 400 }
    )
  }

  const client = await pool.connect()
  
  try {
    const query = `
      SELECT 
        v.id,
        year,
        make,
        model,
        vclass as "VClass",
        trany,
        drive,
        CAST(displ AS NUMERIC) as displ,
        cylinders,
        fueltype1 as "fuelType1",
        NULLIF(fueltype2, '') as "fuelType2",
        CAST(city08 AS NUMERIC) as city08,
        CAST(highway08 AS NUMERIC) as highway08,
        CAST(comb08 AS NUMERIC) as comb08,
        NULLIF(CAST(citya08 AS NUMERIC), 0) as "cityA08",
        NULLIF(CAST(highwaya08 AS NUMERIC), 0) as "highwayA08",
        NULLIF(CAST(comba08 AS NUMERIC), 0) as "combA08",
        startstop as "startStop",
        scharger as "sCharger",
        tcharger as "tCharger",
        CAST(CASE 
          WHEN phevblended = 'true' THEN 'true'
          ELSE 'false' 
        END AS BOOLEAN) as "phevBlended",
        NULLIF(CAST(phevcity AS NUMERIC), 0) as "phevCity",
        NULLIF(CAST(phevhwy AS NUMERIC), 0) as "phevHwy",
        NULLIF(CAST(phevcomb AS NUMERIC), 0) as "phevComb",
        NULLIF(CASE 
          WHEN co2 = -1 THEN NULL 
          ELSE co2 
        END, NULL) as co2,
        NULLIF(CASE 
          WHEN co2a = -1 THEN NULL 
          ELSE co2a 
        END, NULL) as "co2A",
        NULLIF(ghgscore, -1) as "ghgScore",
        NULLIF(ghgscorea, -1) as "ghgScoreA",
        -- Extra EPA fields (vehicle_data.vehicle_extra, filled by scripts/update-epa-vehicles.mjs)
        NULLIF(e.atv_type, '') as "atvType",
        e.ev_motor as "evMotor",
        CAST(NULLIF(e.range_mi, 0) AS NUMERIC) as "rangeMi",
        NULLIF(e.range_a, '') as "rangeA",
        CAST(NULLIF(e.charge240, 0) AS NUMERIC) as "charge240",
        CAST(NULLIF(e.charge120, 0) AS NUMERIC) as "charge120",
        CAST(NULLIF(e.comb_e, 0) AS NUMERIC) as "combE",
        NULLIF(e.fuel_cost08, 0) as "fuelCost08",
        e.you_save_spend as "youSaveSpend",
        NULLIF(e.fe_score, -1) as "feScore"
       FROM vehicles v
       LEFT JOIN vehicle_data.vehicle_extra e ON e.vehicle_id = v.id
       WHERE LOWER(make) = LOWER($1)
       AND normalized_model = TRIM(
         REGEXP_REPLACE(
           REGEXP_REPLACE(LOWER($2), '[^a-z0-9]', ' ', 'g'),
           '\\s+', ' ', 'g'
         )
       )
       AND year::text = $3
       ORDER BY v.id`
    const values = [make, model, year]

    const { rows } = await client.query(query, values)

    return NextResponse.json(rows)
  } catch (error) {
    console.error('Vehicle details database error:', { make, model, year }, error instanceof Error ? error.message : error)
    return NextResponse.json(
      { error: 'Failed to fetch vehicle details' },
      { status: 500 }
    )
  } finally {
    client.release()
  }
} 