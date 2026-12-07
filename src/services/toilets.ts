import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  ToiletCollection,
  ToiletDataSource,
  ToiletFeature,
} from '@/lib/toilets'
import { getAccessibility } from '@/lib/toilets'
import { transformToWgs84, WGS84 } from '@/lib/projections'

const overpassQuery = `
[out:json][timeout:25];
(
  node["amenity"="toilets"](54.25,9.90,54.45,10.28);
  way["amenity"="toilets"](54.25,9.90,54.45,10.28);
  relation["amenity"="toilets"](54.25,9.90,54.45,10.28);
);
out center tags;
`

const overpassEndpoints = [
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
]

interface OverpassElement {
  type: string
  id: number
  lat?: number
  lon?: number
  center?: { lat: number; lon: number }
  tags?: Record<string, string>
}

interface WfsFeatureType {
  name: string
  title: string
}

interface WfsFeatureCollection {
  type?: string
  features?: Array<{
    id?: string | number
    type?: string
    geometry?: { type?: string; coordinates?: unknown }
    properties?: Record<string, unknown> | null
  }>
}

interface SnapshotFeature {
  geometry: { type: string; coordinates: unknown }
  properties: Record<string, unknown>
}

async function loadSnapshot(): Promise<{ features: SnapshotFeature[]; snapshotDate?: string }> {
  const contents = await readFile(
    join(process.cwd(), 'public', 'toilets-snapshot.geojson'),
    'utf8',
  )
  const parsed: unknown = JSON.parse(contents)
  if (
    typeof parsed !== 'object'
    || parsed === null
    || !('features' in parsed)
    || !Array.isArray(parsed.features)
  ) {
    throw new Error('The local toilet snapshot is not a valid feature collection')
  }

  return {
    features: parsed.features as SnapshotFeature[],
    snapshotDate: 'snapshotDate' in parsed && typeof parsed.snapshotDate === 'string'
      ? parsed.snapshotDate
      : undefined,
  }
}

function nullableTag(value: string | undefined): string | null {
  return value ?? null
}

function toOverpassCollection(elements: OverpassElement[]): ToiletFeature[] {
  return elements.flatMap((element) => {
    const latitude = element.lat ?? element.center?.lat
    const longitude = element.lon ?? element.center?.lon
    if (latitude === undefined || longitude === undefined) return []

    const tags = element.tags ?? {}
    const wheelchair = nullableTag(tags.wheelchair)
    const address = [
      tags['addr:street'],
      tags['addr:housenumber'],
      tags['addr:postcode'],
      tags['addr:city'],
    ].filter(Boolean).join(', ') || null

    return [{
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties: {
        id: `${element.type}/${element.id}`,
        name: tags.name ?? tags['name:en'] ?? 'Public toilet',
        osmType: element.type,
        osmId: element.id,
        access: nullableTag(tags.access),
        fee: nullableTag(tags.fee),
        wheelchair,
        accessibility: getAccessibility(wheelchair),
        openingHours: nullableTag(tags.opening_hours),
        operator: nullableTag(tags.operator),
        changingTable: nullableTag(tags.changing_table),
        description: nullableTag(tags.description),
        address,
      },
    }]
  })
}

function readWfsFeatureTypes(xml: string): WfsFeatureType[] {
  const types: WfsFeatureType[] = []
  const featureTypePattern = /<(?:\w+:)?FeatureType\b[^>]*>([\s\S]*?)<\/(?:\w+:)?FeatureType>/gi
  const namePattern = /<(?:\w+:)?Name\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Name>/i
  const titlePattern = /<(?:\w+:)?Title\b[^>]*>([\s\S]*?)<\/(?:\w+:)?Title>/i

  for (const match of xml.matchAll(featureTypePattern)) {
    const name = namePattern.exec(match[1])?.[1]?.trim()
    const title = titlePattern.exec(match[1])?.[1]?.trim() ?? ''
    if (name) types.push({ name, title })
  }

  return types
}

async function getCityWfsTypeName(): Promise<string> {
  const configuredTypeName = process.env.KIEL_TOILET_WFS_TYPENAME
  if (configuredTypeName) return configuredTypeName

  const endpoint = process.env.KIEL_TOILET_WFS_URL
    ?? 'https://ims.kiel.de/geodatenextern/services/Stadtplan/LHKielWmsWfs/MapServer/WFSServer'
  const url = new URL(endpoint)
  url.searchParams.set('service', 'WFS')
  url.searchParams.set('version', '2.0.0')
  url.searchParams.set('request', 'GetCapabilities')
  const response = await fetch(url, { signal: AbortSignal.timeout(12_000) })
  if (!response.ok) throw new Error(`Kiel WFS capabilities returned ${response.status}`)

  const text = await response.text()
  if (!text.includes('WFS_Capabilities')) {
    throw new Error('Kiel WFS returned a non-capabilities response')
  }

  const matchingType = readWfsFeatureTypes(text).find(({ name, title }) =>
    /toilet|toilett|sanit|wc/i.test(`${name} ${title}`),
  )
  if (!matchingType) throw new Error('Kiel WFS advertises no public toilet feature type')
  return matchingType.name
}

function propertyValue(properties: Record<string, unknown>, names: string[]): unknown {
  const entries = Object.entries(properties)
  for (const name of names) {
    const match = entries.find(([key]) => key.toLocaleLowerCase() === name)
    if (match && match[1] !== null && match[1] !== undefined && match[1] !== '') {
      return match[1]
    }
  }
  return null
}

function textValue(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() || null
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return null
}

function mapCityFeature(
  feature: NonNullable<WfsFeatureCollection['features']>[number],
  index: number,
): ToiletFeature | null {
  if (feature.geometry?.type !== 'Point' || !Array.isArray(feature.geometry.coordinates)) return null
  const [x, y] = feature.geometry.coordinates
  if (typeof x !== 'number' || typeof y !== 'number') return null

  const sourceCrs = process.env.KIEL_TOILET_WFS_CRS ?? WGS84
  const [longitude, latitude] = sourceCrs === WGS84
    ? [x, y]
    : transformToWgs84([x, y], sourceCrs)
  if (Math.abs(longitude) > 180 || Math.abs(latitude) > 90) return null

  const sourceProperties = feature.properties ?? {}
  const wheelchair = textValue(propertyValue(sourceProperties, [
    'wheelchair', 'rollstuhlgerecht', 'barrierefrei', 'barrierefreiheit',
  ]))
  const name = textValue(propertyValue(sourceProperties, [
    'name', 'bezeichnung', 'objektname', 'titel',
  ])) ?? 'Public toilet'
  const address = textValue(propertyValue(sourceProperties, [
    'address', 'adresse', 'anschrift', 'standort',
  ]))
  const fee = textValue(propertyValue(sourceProperties, [
    'fee', 'gebuehr', 'gebühr', 'kostenpflichtig', 'entgelt',
  ]))
  const openingHours = textValue(propertyValue(sourceProperties, [
    'opening_hours', 'oeffnungszeiten', 'öffnungszeiten',
  ]))
  const attributes = Object.fromEntries(
    Object.entries(sourceProperties).map(([key, value]) => [
      key,
      typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
        ? value
        : null,
    ]),
  )

  return {
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [longitude, latitude] },
    properties: {
      id: `city-wfs/${feature.id ?? index}`,
      name,
      osmType: null,
      osmId: null,
      access: textValue(propertyValue(sourceProperties, ['access', 'zugang'])),
      fee,
      wheelchair,
      accessibility: getAccessibility(wheelchair),
      openingHours,
      operator: textValue(propertyValue(sourceProperties, ['operator', 'betreiber'])),
      changingTable: textValue(propertyValue(sourceProperties, ['changing_table', 'wickeltisch'])),
      description: textValue(propertyValue(sourceProperties, ['description', 'beschreibung'])),
      address,
      attributes,
    },
  }
}

async function fetchCityWfs(): Promise<ToiletFeature[]> {
  const endpoint = process.env.KIEL_TOILET_WFS_URL
    ?? 'https://ims.kiel.de/geodatenextern/services/Stadtplan/LHKielWmsWfs/MapServer/WFSServer'
  const typeName = await getCityWfsTypeName()
  const url = new URL(endpoint)
  url.searchParams.set('service', 'WFS')
  url.searchParams.set('version', '2.0.0')
  url.searchParams.set('request', 'GetFeature')
  url.searchParams.set('typeNames', typeName)
  url.searchParams.set('outputFormat', 'application/json')
  url.searchParams.set('srsName', 'EPSG:4326')
  const response = await fetch(url, {
    headers: { accept: 'application/geo+json, application/json' },
    signal: AbortSignal.timeout(15_000),
    next: { revalidate: 1800 },
  })
  if (!response.ok) throw new Error(`Kiel WFS feature request returned ${response.status}`)

  const data = await response.json() as WfsFeatureCollection
  if (data.type !== 'FeatureCollection' || !Array.isArray(data.features)) {
    throw new Error('Kiel WFS returned an invalid feature collection')
  }

  const features = data.features
    .map(mapCityFeature)
    .filter((feature): feature is ToiletFeature => feature !== null)
  if (features.length === 0) throw new Error('Kiel WFS returned no usable public toilet features')
  return features
}

async function fetchOverpass(): Promise<ToiletFeature[]> {
  const failures: string[] = []
  for (const endpoint of overpassEndpoints) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/x-www-form-urlencoded',
          'user-agent': 'LooCal-Kiel/1.0 (student Geographical Web Science project)',
        },
        body: `data=${encodeURIComponent(overpassQuery)}`,
        signal: AbortSignal.timeout(30_000),
        next: { revalidate: 1800 },
      })
      if (!response.ok) {
        failures.push(`${endpoint} returned ${response.status}`)
        continue
      }

      const data = await response.json() as { elements?: OverpassElement[] }
      if (!Array.isArray(data.elements)) {
        failures.push(`${endpoint} returned an invalid response`)
        continue
      }

      const features = toOverpassCollection(data.elements)
      if (features.length === 0) {
        failures.push(`${endpoint} returned no usable toilet features`)
        continue
      }
      return features
    } catch (error) {
      failures.push(`${endpoint}: ${error instanceof Error ? error.message : 'request failed'}`)
    }
  }

  throw new Error(failures.join('; '))
}

export async function getToiletCollection(): Promise<ToiletCollection> {
  try {
    const features = await fetchCityWfs()
    return { type: 'FeatureCollection', features, source: 'city-wfs' }
  } catch (cityError) {
    console.warn('Kiel municipal WFS unavailable; trying Overpass:', cityError)
  }

  try {
    const features = await fetchOverpass()
    return { type: 'FeatureCollection', features, source: 'overpass' }
  } catch (overpassError) {
    console.warn('Overpass unavailable; serving the local toilet snapshot:', overpassError)
  }

  const data = await loadSnapshot()
  const features = data.features.flatMap((feature, index): ToiletFeature[] => {
    const coordinates = feature.geometry.coordinates
    if (
      feature.geometry.type !== 'Point'
      || !Array.isArray(coordinates)
      || typeof coordinates[0] !== 'number'
      || typeof coordinates[1] !== 'number'
    ) return []

    const properties = feature.properties
    const wheelchair = textValue(properties.wheelchair)
    const stringProperty = (key: string) => textValue(properties[key])
    const osmIdValue = properties.osmId

    return [{
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [coordinates[0], coordinates[1]],
      },
      properties: {
        id: stringProperty('id') ?? `snapshot/${index}`,
        name: stringProperty('name') ?? 'Public toilet',
        osmType: stringProperty('osmType'),
        osmId: typeof osmIdValue === 'number' ? osmIdValue : null,
        access: stringProperty('access'),
        fee: stringProperty('fee'),
        wheelchair,
        accessibility: getAccessibility(wheelchair),
        openingHours: stringProperty('openingHours'),
        operator: stringProperty('operator'),
        changingTable: stringProperty('changingTable'),
        description: stringProperty('description'),
        address: stringProperty('address'),
      },
    }]
  })

  if (features.length === 0) {
    throw new Error('The local toilet snapshot is empty')
  }

  return {
    type: 'FeatureCollection',
    features,
    source: 'snapshot' satisfies ToiletDataSource,
    snapshotDate: data.snapshotDate,
  }
}
