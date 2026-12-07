import { NextResponse } from 'next/server'
import { getToiletCollection } from '@/services/toilets'

export const revalidate = 1800

export async function GET() {
  try {
    const collection = await getToiletCollection()
    return NextResponse.json(collection, {
      headers: { 'Cache-Control': 'public, s-maxage=1800, stale-while-revalidate=3600' },
    })
  } catch (error) {
    console.error('Unable to retrieve Kiel toilet data:', error)
    return NextResponse.json(
      { error: 'Toilet data and the local snapshot are unavailable.' },
      { status: 502 },
    )
  }
}
