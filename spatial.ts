import type { BoundaryCollection, BoundaryFeature, ToiletFeature } from '@/lib/toilets'

function pointInRing(longitude: number, latitude: number, ring: number[][]): boolean {
  let inside = false

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    const crosses = (yi > latitude) !== (yj > latitude)
      && longitude < ((xj - xi) * (latitude - yi)) / (yj - yi) + xi

    if (crosses) inside = !inside
  }

  return inside
}

function pointInPolygon(longitude: number, latitude: number, rings: number[][][]): boolean {
  return pointInRing(longitude, latitude, rings[0])
    && !rings.slice(1).some((ring) => pointInRing(longitude, latitude, ring))
}

function pointInFeature(longitude: number, latitude: number, feature: BoundaryFeature): boolean {
  const { geometry } = feature
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
  return polygons.some((polygon) => pointInPolygon(longitude, latitude, polygon))
}

export function isInsideBoundary(
  toilet: ToiletFeature,
  boundary: BoundaryCollection,
): boolean {
  const [longitude, latitude] = toilet.geometry.coordinates
  return boundary.features.some((feature) => pointInFeature(longitude, latitude, feature))
}

export function distanceInMeters(
  from: [number, number],
  to: [number, number],
): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180
  const [fromLongitude, fromLatitude] = from.map(radians)
  const [toLongitude, toLatitude] = to.map(radians)
  const latitudeDelta = toLatitude - fromLatitude
  const longitudeDelta = toLongitude - fromLongitude
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2

  return 6_371_000 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))
}
