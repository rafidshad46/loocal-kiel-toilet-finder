import { NextResponse } from 'next/server'
import type { BoundaryCollection } from '@/lib/toilets'
import { WGS84 } from '@/lib/projections'

export const revalidate = 86_400

export async function GET() {
  const endpoint = process.env.VG250_WFS_URL ?? 'https://sgx.geodatenzentrum.de/wfs_vg250'
  const url = new URL(endpoint)
  url.searchParams.set('service', 'WFS')
  url.searchParams.set('version', '2.0.0')
  url.searchParams.set('request', 'GetFeature')
  url.searchParams.set('typeNames', 'vg250:vg250_gem')
  url.searchParams.set('outputFormat', 'application/json')
  url.searchParams.set('srsName', WGS84)
  url.searchParams.set('CQL_FILTER', "gen='Kiel'")

  try {
    const response = await fetch(url, {
      headers: { accept: 'application/geo+json, application/json' },
      signal: AbortSignal.timeout(15_000),
      next: { revalidate },
    })
    if (!response.ok) throw new Error(`VG250 WFS returned ${response.status}`)

    const data = await response.json() as BoundaryCollection
    const validFeatures = data.features?.filter((feature) =>
      (feature.geometry?.type === 'Polygon' || feature.geometry?.type === 'MultiPolygon')
      && Array.isArray(feature.geometry.coordinates),
    ) ?? []
    if (data.type !== 'FeatureCollection' || validFeatures.length === 0) {
      throw new Error('VG250 WFS returned no usable Kiel boundary geometry')
    }

    return NextResponse.json({ type: 'FeatureCollection', features: validFeatures }, {
      headers: { 'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=172800' },
    })
  } catch (error) {
    console.error('Unable to retrieve the VG250 Kiel boundary:', error)
    return NextResponse.json(
      { error: 'Kiel administrative boundary is temporarily unavailable.' },
      { status: 502 },
    )
  }
}
