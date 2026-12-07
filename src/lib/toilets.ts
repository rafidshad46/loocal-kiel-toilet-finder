export type ToiletDataSource = 'city-wfs' | 'overpass' | 'snapshot'
export type Accessibility = 'step-free' | 'low-barrier' | 'not-step-free' | 'unknown'

export interface ToiletProperties {
  id: string
  name: string
  osmType: string | null
  osmId: number | null
  access: string | null
  fee: string | null
  wheelchair: string | null
  accessibility: Accessibility
  openingHours: string | null
  operator: string | null
  changingTable: string | null
  description: string | null
  address: string | null
  attributes?: Record<string, string | number | boolean | null>
}

export interface ToiletFeature {
  type: 'Feature'
  geometry: {
    type: 'Point'
    coordinates: [number, number]
  }
  properties: ToiletProperties
}

export interface ToiletCollection {
  type: 'FeatureCollection'
  features: ToiletFeature[]
  source?: ToiletDataSource
  snapshotDate?: string
}

export type BoundaryGeometry =
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'MultiPolygon'; coordinates: number[][][][] }

export interface BoundaryFeature {
  type: 'Feature'
  geometry: BoundaryGeometry
  properties: Record<string, string | number | null>
}

export interface BoundaryCollection {
  type: 'FeatureCollection'
  features: BoundaryFeature[]
}

export type ToiletFilter = 'all' | 'free' | 'accessible'

export function getAccessibility(wheelchair: string | null): Accessibility {
  switch (wheelchair?.toLocaleLowerCase()) {
    case 'yes':
      return 'step-free'
    case 'limited':
      return 'low-barrier'
    case 'no':
      return 'not-step-free'
    default:
      return 'unknown'
  }
}
