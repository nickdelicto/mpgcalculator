export interface Vehicle {
  year: number
  make: string
  model: string
  VClass: string
  trany: string
  drive: string
  displ: number
  cylinders: number
  fuelType1: string
  fuelType2: string | null
  city08: number
  highway08: number
  comb08: number
  cityA08: number | null
  highwayA08: number | null
  combA08: number | null
  startStop: string
  sCharger: string
  tCharger: string
  phevBlended: boolean
  phevCity: number | null
  phevHwy: number | null
  phevComb: number | null
  co2: number | null
  co2A: number | null
  ghgScore: number | null
  ghgScoreA: number | null
  // Extra EPA fields (null when the vehicle has no vehicle_data.vehicle_extra row)
  id?: number
  atvType?: string | null
  evMotor?: string | null
  rangeMi?: number | null
  rangeA?: string | null
  charge240?: number | null
  charge120?: number | null
  /** kWh per 100 miles (EVs and PHEVs) */
  combE?: number | null
  /** EPA estimated annual fuel cost, $ */
  fuelCost08?: number | null
  /** EPA: + saves / - spends this much over 5 years vs the average new vehicle */
  youSaveSpend?: number | null
  feScore?: number | null
}

export interface Make {
  make: string
}

export interface Model {
  model: string
}

export interface Year {
  year: number
} 