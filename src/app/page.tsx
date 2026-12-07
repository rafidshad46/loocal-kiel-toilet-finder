'use client'

import dynamic from 'next/dynamic'
import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  FaChevronRight,
  FaDownload,
  FaExternalLinkAlt,
  FaLocationArrow,
  FaMapMarkerAlt,
  FaSearch,
  FaToilet,
  FaWheelchair,
} from 'react-icons/fa'
import type {
  BoundaryCollection,
  ToiletCollection,
  ToiletDataSource,
  ToiletFeature,
  ToiletFilter,
} from '@/lib/toilets'
import { distanceInMeters, isInsideBoundary } from '@/lib/spatial'
import type { Basemap } from '@/components/map/ToiletMap'

const ToiletMap = dynamic(() => import('@/components/map/ToiletMap'), {
  ssr: false,
  loading: () => <div className="map-loading">Preparing the Kiel map…</div>,
})

const geoServerConfigured = Boolean(
  process.env.NEXT_PUBLIC_GEOSERVER_WMS_URL && process.env.NEXT_PUBLIC_GEOSERVER_WMS_LAYER,
)

const filters: { id: ToiletFilter; label: string }[] = [
  { id: 'all', label: 'All toilets' },
  { id: 'free', label: 'Free' },
  { id: 'accessible', label: 'Wheelchair' },
]

const dataSourceLabels: Record<ToiletDataSource, string> = {
  'city-wfs': 'City WFS',
  overpass: 'OpenStreetMap Overpass',
  snapshot: 'Local snapshot',
}

function accessibilityLabel(value: ToiletFeature['properties']['accessibility']) {
  switch (value) {
    case 'step-free':
      return 'Step-free'
    case 'low-barrier':
      return 'Low barrier'
    case 'not-step-free':
      return 'Not step-free'
    default:
      return 'Accessibility unknown'
  }
}

function formatDistance(distance: number) {
  return distance < 1000
    ? `${Math.round(distance)} m`
    : `${(distance / 1000).toFixed(1)} km`
}

function downloadGeoJSON(features: ToiletFeature[]) {
  const collection: ToiletCollection = { type: 'FeatureCollection', features }
  const blob = new Blob([JSON.stringify(collection, null, 2)], { type: 'application/geo+json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'kiel-public-toilets.geojson'
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function HomePage() {
  const [toilets, setToilets] = useState<ToiletFeature[]>([])
  const [boundary, setBoundary] = useState<BoundaryCollection | null>(null)
  const [dataSource, setDataSource] = useState<ToiletDataSource | null>(null)
  const [snapshotDate, setSnapshotDate] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [boundaryError, setBoundaryError] = useState<string | null>(null)
  const [locationError, setLocationError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState<ToiletFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showBoundary, setShowBoundary] = useState(true)
  const [showGeoServer, setShowGeoServer] = useState(false)
  const [basemap, setBasemap] = useState<Basemap>('colour')
  const [userCoordinates, setUserCoordinates] = useState<[number, number] | null>(null)
  const [mapCoordinate, setMapCoordinate] = useState<[number, number] | null>(null)

  const loadToilets = useCallback(async () => {
    setLoading(true)
    setError(null)
    setBoundaryError(null)

    const [toiletResult, boundaryResult] = await Promise.allSettled([
      fetch('/api/toilets', { cache: 'no-store' }),
      fetch('/api/boundary', { cache: 'no-store' }),
    ])

    try {
      if (toiletResult.status === 'rejected') throw toiletResult.reason
      const response = toiletResult.value
      const data = await response.json() as ToiletCollection | { error?: string }
      if (!response.ok) {
        throw new Error('error' in data ? data.error : 'Could not load toilet data.')
      }
      if (!('features' in data) || !Array.isArray(data.features)) {
        throw new Error('The data service returned an unexpected response.')
      }

      setToilets(data.features)
      setDataSource(data.source ?? 'overpass')
      setSnapshotDate(data.snapshotDate ?? null)
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load toilet data.')
    }

    if (boundaryResult.status === 'fulfilled' && boundaryResult.value.ok) {
      try {
        const data = await boundaryResult.value.json() as BoundaryCollection
        if (data.type === 'FeatureCollection' && Array.isArray(data.features) && data.features.length) {
          setBoundary(data)
        } else {
          setBoundary(null)
          setBoundaryError('VG250 returned no usable Kiel boundary.')
        }
      } catch {
        setBoundary(null)
        setBoundaryError('Could not read the Kiel boundary response.')
      }
    } else {
      setBoundary(null)
      setBoundaryError('Kiel boundary is unavailable; spatial filtering is temporarily off.')
    }

    setLoading(false)
  }, [])

  useEffect(() => {
    void loadToilets()
  }, [loadToilets])

  const visibleToilets = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase()

    return toilets.filter((toilet) => {
      const { properties } = toilet
      const [longitude, latitude] = toilet.geometry.coordinates
      const insideBoundary = !boundary || isInsideBoundary(toilet, boundary)
      const matchesFilter =
        filter === 'all' ||
        (filter === 'free' && properties.fee === 'no') ||
        (filter === 'accessible' && properties.wheelchair === 'yes')
      const searchableText = [
        properties.name,
        properties.operator,
        properties.description,
        properties.openingHours,
        properties.address,
        ...Object.values(properties.attributes ?? {}),
      ].filter(Boolean).join(' ').toLocaleLowerCase()

      return insideBoundary
        && matchesFilter
        && (!normalizedSearch || searchableText.includes(normalizedSearch))
        && Number.isFinite(longitude)
        && Number.isFinite(latitude)
    })
  }, [boundary, filter, search, toilets])

  const nearestToilet = useMemo(() => {
    if (!userCoordinates || visibleToilets.length === 0) return null
    return visibleToilets
      .map((toilet) => ({
        toilet,
        distance: distanceInMeters(userCoordinates, toilet.geometry.coordinates),
      }))
      .sort((a, b) => a.distance - b.distance)[0]
  }, [userCoordinates, visibleToilets])

  const handleSelect = useCallback((id: string) => {
    setSelectedId(id)
  }, [])

  const handleLocation = useCallback((coordinates: [number, number]) => {
    setUserCoordinates(coordinates)
    setLocationError(null)
  }, [])

  const handleLocationError = useCallback((message: string) => {
    setLocationError(message)
  }, [])

  const handleMapCoordinate = useCallback((coordinates: [number, number]) => {
    setMapCoordinate(coordinates)
  }, [])

  const freeCount = toilets.filter(({ properties }) => properties.fee === 'no').length
  const accessibleCount = toilets.filter(
    ({ properties }) => properties.wheelchair === 'yes',
  ).length

  return (
    <main className="app-shell">
      <header className="topbar">
        <Link className="brand" href="/" aria-label="Kiel Loo Finder home">
          <span className="brand-mark"><FaToilet aria-hidden="true" /></span>
          <span className="brand-copy">
            <strong>loo<span>Cal</span></strong>
            <small>KIEL, GERMANY</small>
          </span>
        </Link>
        <div className="topbar-right">
          <span className="data-source">
            <span className={dataSource === 'snapshot' ? 'live-dot snapshot-dot' : 'live-dot'} />
            {dataSource ? dataSourceLabels[dataSource] : 'LOADING DATA'}
          </span>
          <a className="osm-link" href="https://www.openstreetmap.org/" target="_blank" rel="noreferrer">
            OpenStreetMap <FaExternalLinkAlt aria-hidden="true" />
          </a>
        </div>
      </header>

      <section className="intro">
        <div>
          <div className="eyebrow"><span /> YOUR CITY, A LITTLE MORE COMFORTABLE</div>
          <h1>Find a loo in <em>Kiel.</em></h1>
          <p>Public toilets around the city, with municipal and community map data.</p>
        </div>
        <div className="intro-note">
          <span className="intro-note-icon"><FaMapMarkerAlt aria-hidden="true" /></span>
          <div><strong>Made for getting there</strong><span>Explore the map or browse places nearby</span></div>
        </div>
      </section>

      <section className="workspace" aria-label="Kiel public toilet map">
        <aside className="sidebar">
          <div className="sidebar-heading">
            <div><span className="section-kicker">THE CITY GUIDE</span><h2>Public toilets</h2></div>
            <button className="icon-button refresh-button" onClick={() => void loadToilets()} disabled={loading} aria-label="Refresh toilet data" title="Refresh data">
              <span className={loading ? 'refresh-icon spinning' : 'refresh-icon'}>↻</span>
            </button>
          </div>

          <div className="stats-row" aria-live="polite">
            <div className="stat-card"><strong>{loading || error ? '—' : toilets.length}</strong><span>ON THE MAP</span></div>
            <div className="stat-card"><strong>{loading || error ? '—' : freeCount}</strong><span>MARKED FREE</span></div>
            <div className="stat-card"><strong>{loading || error ? '—' : accessibleCount}</strong><span>WHEELCHAIR*</span></div>
          </div>

          <label className="search-box">
            <FaSearch aria-hidden="true" />
            <input
              type="search"
              placeholder="Search toilets…"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              aria-label="Search public toilets"
            />
            {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search">×</button>}
          </label>

          <div className="filter-heading"><span>QUICK FILTERS</span><span>{visibleToilets.length} places</span></div>
          <div className="filter-tabs" role="group" aria-label="Filter toilets">
            {filters.map((item) => (
              <button
                key={item.id}
                className={filter === item.id ? 'filter-tab active' : 'filter-tab'}
                onClick={() => setFilter(item.id)}
                aria-pressed={filter === item.id}
              >
                {item.id === 'accessible' && <FaWheelchair aria-hidden="true" />}
                {item.label}
              </button>
            ))}
          </div>

          <div className="places-list" aria-live="polite">
            {loading && (
              <div className="list-state"><span className="loading-spinner" /><strong>Finding toilets around Kiel…</strong><span>Checking city, OpenStreetMap and local data</span></div>
            )}
            {!loading && error && (
              <div className="list-state error-state">
                <strong>Couldn’t load the map data</strong><span>{error}</span>
                <button className="retry-button" onClick={() => void loadToilets()}>Try again</button>
              </div>
            )}
            {!loading && !error && visibleToilets.length === 0 && (
              <div className="list-state">
                <strong>{toilets.length ? 'No matching places' : 'No toilets found yet'}</strong>
                <span>{toilets.length ? 'Try another search or filter.' : 'There are no mapped toilets in this area right now.'}</span>
              </div>
            )}
            {!loading && !error && visibleToilets.map((toilet) => {
              const { properties } = toilet
              const isSelected = selectedId === properties.id
              const [longitude, latitude] = toilet.geometry.coordinates

              return (
                <button
                  type="button"
                  key={properties.id}
                  className={isSelected ? 'place-card selected' : 'place-card'}
                  onClick={() => handleSelect(properties.id)}
                  aria-pressed={isSelected}
                >
                  <span className="place-marker"><FaToilet aria-hidden="true" /></span>
                  <span className="place-info">
                    <strong>{properties.name}</strong>
                    <span className="place-coordinates">{latitude.toFixed(4)}° N · {longitude.toFixed(4)}° E</span>
                    {properties.address && <span className="place-address">{properties.address}</span>}
                    <span className="place-tags">
                      {properties.fee === 'no' && <span className="tag free-tag">FREE</span>}
                      <span className={properties.accessibility === 'step-free' ? 'tag access-tag' : 'tag muted-tag'}>
                        {properties.accessibility === 'step-free' && <FaWheelchair aria-hidden="true" />}
                        {accessibilityLabel(properties.accessibility)}
                      </span>
                    </span>
                    {properties.openingHours && <span className="opening-hours">{properties.openingHours}</span>}
                  </span>
                  <FaChevronRight className="place-chevron" aria-hidden="true" />
                </button>
              )
            })}
          </div>

          <div className="sidebar-footer">
            <span>*Accessibility follows source data and is not independently verified. Missing information is unknown.</span>
            {dataSource === 'snapshot' && snapshotDate && <span>Offline snapshot collected {snapshotDate}.</span>}
            <button
              type="button"
              className="download-button"
              onClick={() => downloadGeoJSON(visibleToilets)}
              disabled={loading || Boolean(error) || visibleToilets.length === 0}
            >
              <FaDownload aria-hidden="true" /> Export {visibleToilets.length || ''} as GeoJSON
            </button>
          </div>
        </aside>

        <div className="map-panel">
          <div className="map-toolbar">
            <div className="map-toolbar-title">
              <span className="map-toolbar-icon"><FaLocationArrow aria-hidden="true" /></span>
              <div><strong>Kiel, Schleswig-Holstein</strong><span>Explore public facilities across the city</span></div>
            </div>
            <div className="map-toolbar-actions">
              <label className="basemap-select">
                <span>Basemap</span>
                <select value={basemap} onChange={(event) => setBasemap(event.target.value as Basemap)} aria-label="Select map basemap">
                  <option value="colour">TopPlusOpen colour</option>
                  <option value="grey">TopPlusOpen grey</option>
                  <option value="osm">OpenStreetMap</option>
                </select>
              </label>
              <span className="map-count">{error ? '—' : visibleToilets.length} <span>shown</span></span>
            </div>
          </div>
          <div className="layer-controls" role="group" aria-label="Map layers">
            <label><input type="checkbox" checked={showBoundary} onChange={(event) => setShowBoundary(event.target.checked)} /> VG250 boundary</label>
            {geoServerConfigured && (
              <label><input type="checkbox" checked={showGeoServer} onChange={(event) => setShowGeoServer(event.target.checked)} /> GeoServer WMS</label>
            )}
            <span className="layer-credit">TopPlusOpen © BKG · OSM toilet data © OpenStreetMap</span>
          </div>
          <div className="map-information" aria-live="polite">
            {nearestToilet && (
              <span><FaLocationArrow aria-hidden="true" /> Nearest: <strong>{nearestToilet.toilet.properties.name}</strong> · {formatDistance(nearestToilet.distance)}</span>
            )}
            {mapCoordinate && (
              <span>Selected coordinate: {mapCoordinate[1].toFixed(5)}° N, {mapCoordinate[0].toFixed(5)}° E</span>
            )}
            {locationError && <span className="map-info-error">{locationError}</span>}
            {boundaryError && <span className="map-info-error">{boundaryError}</span>}
          </div>
          <div className="map-canvas">
            {error ? (
              <div className="map-error"><FaMapMarkerAlt aria-hidden="true" /><strong>Map data unavailable</strong><span>Check your connection and try again.</span><button onClick={() => void loadToilets()}>Retry</button></div>
            ) : (
              <ToiletMap
                toilets={visibleToilets}
                boundary={boundary}
                selectedId={selectedId}
                basemap={basemap}
                showBoundary={showBoundary}
                showGeoServer={showGeoServer}
                onSelect={handleSelect}
                onLocation={handleLocation}
                onMapCoordinate={handleMapCoordinate}
                onLocationError={handleLocationError}
              />
            )}
            <div className="map-legend"><span className="legend-dot" /> Public toilet <span className="legend-divider" /> <FaWheelchair aria-hidden="true" /> Step-free</div>
          </div>
        </div>
      </section>

      <footer className="page-footer">
        <span>Student project · Geographical Web Science</span>
        <span>Data: <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> via Overpass API <span className="footer-separator">·</span> VG250 boundary via BKG</span>
      </footer>
    </main>
  )
}
