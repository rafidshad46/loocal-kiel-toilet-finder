'use client'

import Feature from 'ol/Feature'
import GeoJSON from 'ol/format/GeoJSON'
import Map from 'ol/Map'
import Overlay from 'ol/Overlay'
import View from 'ol/View'
import { fromLonLat, toLonLat } from 'ol/proj'
import { isEmpty } from 'ol/extent'
import { Point } from 'ol/geom'
import TileLayer from 'ol/layer/Tile'
import VectorLayer from 'ol/layer/Vector'
import OSM from 'ol/source/OSM'
import TileWMS from 'ol/source/TileWMS'
import VectorSource from 'ol/source/Vector'
import { Circle, Fill, Stroke, Style } from 'ol/style'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { BoundaryCollection, ToiletFeature } from '@/lib/toilets'
import { WGS84, WEB_MERCATOR } from '@/lib/projections'

export type Basemap = 'colour' | 'grey' | 'osm'

const topPlusUrl = process.env.NEXT_PUBLIC_TOPPLUS_WMS_URL
  ?? 'https://sgx.geodatenzentrum.de/wms_topplus_open'
const topPlusColourLayer = process.env.NEXT_PUBLIC_TOPPLUS_WMS_COLOUR_LAYER ?? 'web'
const topPlusGreyLayer = process.env.NEXT_PUBLIC_TOPPLUS_WMS_GREY_LAYER ?? 'web_grau'
const topPlusAttribution = `Kartendarstellung: © BKG (${new Date().getFullYear()})`
const geoServerUrl = process.env.NEXT_PUBLIC_GEOSERVER_WMS_URL
const geoServerLayerName = process.env.NEXT_PUBLIC_GEOSERVER_WMS_LAYER

interface ToiletMapProps {
  toilets: ToiletFeature[]
  boundary: BoundaryCollection | null
  selectedId: string | null
  basemap: Basemap
  showBoundary: boolean
  showGeoServer: boolean
  onSelect: (id: string) => void
  onLocation: (coordinates: [number, number]) => void
  onMapCoordinate: (coordinates: [number, number]) => void
  onLocationError: (message: string) => void
}

export default function ToiletMap({
  toilets,
  boundary,
  selectedId,
  basemap,
  showBoundary,
  showGeoServer,
  onSelect,
  onLocation,
  onMapCoordinate,
  onLocationError,
}: ToiletMapProps) {
  const targetRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<Map | null>(null)
  const toiletSourceRef = useRef<VectorSource | null>(null)
  const toiletLayerRef = useRef<VectorLayer<VectorSource> | null>(null)
  const boundarySourceRef = useRef<VectorSource | null>(null)
  const boundaryLayerRef = useRef<VectorLayer<VectorSource> | null>(null)
  const colourLayerRef = useRef<TileLayer<TileWMS> | null>(null)
  const greyLayerRef = useRef<TileLayer<TileWMS> | null>(null)
  const osmLayerRef = useRef<TileLayer<OSM> | null>(null)
  const geoServerLayerRef = useRef<TileLayer<TileWMS> | null>(null)
  const locationSourceRef = useRef<VectorSource | null>(null)
  const popupOverlayRef = useRef<Overlay | null>(null)
  const popupElementRef = useRef<HTMLDivElement | null>(null)
  const selectedIdRef = useRef(selectedId)
  const toiletsRef = useRef(toilets)
  const onSelectRef = useRef(onSelect)
  const onLocationRef = useRef(onLocation)
  const onMapCoordinateRef = useRef(onMapCoordinate)
  const onLocationErrorRef = useRef(onLocationError)
  const boundaryFittedRef = useRef(false)
  const [popupElement, setPopupElement] = useState<HTMLDivElement | null>(null)
  const [popupToiletId, setPopupToiletId] = useState<string | null>(null)
  const [mapReady, setMapReady] = useState(false)

  selectedIdRef.current = selectedId
  toiletsRef.current = toilets
  onSelectRef.current = onSelect
  onLocationRef.current = onLocation
  onMapCoordinateRef.current = onMapCoordinate
  onLocationErrorRef.current = onLocationError

  useEffect(() => {
    if (!targetRef.current) return

    const colourLayer = new TileLayer({
      source: new TileWMS({
        url: topPlusUrl,
        params: { LAYERS: topPlusColourLayer, FORMAT: 'image/png', VERSION: '1.3.0' },
        serverType: 'geoserver',
        attributions: topPlusAttribution,
      }),
      visible: true,
    })
    const greyLayer = new TileLayer({
      source: new TileWMS({
        url: topPlusUrl,
        params: { LAYERS: topPlusGreyLayer, FORMAT: 'image/png', VERSION: '1.3.0' },
        serverType: 'geoserver',
        attributions: topPlusAttribution,
      }),
      visible: false,
    })
    const osmLayer = new TileLayer({
      source: new OSM(),
      visible: false,
    })
    const boundarySource = new VectorSource()
    const boundaryLayer = new VectorLayer({
      source: boundarySource,
      style: new Style({
        fill: new Fill({ color: 'rgba(39, 119, 101, 0.06)' }),
        stroke: new Stroke({ color: '#277765', width: 2 }),
      }),
      visible: true,
    })
    const toiletSource = new VectorSource()
    const toiletLayer = new VectorLayer({
      source: toiletSource,
      style: (feature) => {
        const isSelected = feature.get('id') === selectedIdRef.current
        const isAccessible = feature.get('wheelchair') === 'yes'
        return new Style({
          image: new Circle({
            radius: isSelected ? 10 : 7,
            fill: new Fill({
              color: isSelected ? '#123e37' : isAccessible ? '#277765' : '#58a895',
            }),
            stroke: new Stroke({ color: '#ffffff', width: 2 }),
          }),
        })
      },
    })
    const locationSource = new VectorSource()
    const locationLayer = new VectorLayer({
      source: locationSource,
      style: new Style({
        image: new Circle({
          radius: 7,
          fill: new Fill({ color: '#3977c5' }),
          stroke: new Stroke({ color: '#ffffff', width: 2 }),
        }),
      }),
    })
    const geoServerLayer = geoServerUrl && geoServerLayerName
      ? new TileLayer({
          source: new TileWMS({
            url: geoServerUrl,
            params: { LAYERS: geoServerLayerName, FORMAT: 'image/png', TRANSPARENT: true },
            attributions: 'GeoServer overlay',
          }),
          visible: false,
        })
      : null
    const map = new Map({
      target: targetRef.current,
      layers: [
        colourLayer,
        greyLayer,
        osmLayer,
        ...(geoServerLayer ? [geoServerLayer] : []),
        boundaryLayer,
        toiletLayer,
        locationLayer,
      ],
      view: new View({
        projection: WEB_MERCATOR,
        center: fromLonLat([10.1228, 54.3233], WEB_MERCATOR),
        zoom: 12,
        minZoom: 9,
        maxZoom: 19,
      }),
    })
    const popupElement = document.createElement('div')
    popupElement.className = 'ol-feature-popup'
    const popupOverlay = new Overlay({
      element: popupElement,
      autoPan: { animation: { duration: 200 } },
      offset: [0, -12],
      positioning: 'bottom-center',
    })
    map.addOverlay(popupOverlay)
    map.on('singleclick', (event) => {
      const clicked: { id: string | null; coordinate?: number[] } = { id: null }
      map.forEachFeatureAtPixel(event.pixel, (feature, layer) => {
        if (layer === toiletLayer && feature instanceof Feature) {
          const geometry = feature.getGeometry()
          if (geometry instanceof Point) {
            const id = feature.get('id')
            if (typeof id === 'string') {
              clicked.id = id
              clicked.coordinate = geometry.getCoordinates()
            }
          }
          return true
        }
        return undefined
      })

      if (clicked.id && clicked.coordinate) {
        onSelectRef.current(clicked.id)
        setPopupToiletId(clicked.id)
        popupOverlay.setPosition(clicked.coordinate)
        return
      }

      const [longitude, latitude] = toLonLat(event.coordinate, WEB_MERCATOR)
      onMapCoordinateRef.current([longitude, latitude])
      setPopupToiletId(null)
      popupOverlay.setPosition(undefined)
    })

    mapRef.current = map
    toiletSourceRef.current = toiletSource
    toiletLayerRef.current = toiletLayer
    boundarySourceRef.current = boundarySource
    boundaryLayerRef.current = boundaryLayer
    colourLayerRef.current = colourLayer
    greyLayerRef.current = greyLayer
    osmLayerRef.current = osmLayer
    geoServerLayerRef.current = geoServerLayer
    locationSourceRef.current = locationSource
    popupOverlayRef.current = popupOverlay
    popupElementRef.current = popupElement
    setPopupElement(popupElement)
    setMapReady(true)

    const resizeObserver = new ResizeObserver(() => map.updateSize())
    resizeObserver.observe(targetRef.current)

    return () => {
      resizeObserver.disconnect()
      map.setTarget(undefined)
      map.dispose()
      mapRef.current = null
      toiletSourceRef.current = null
      toiletLayerRef.current = null
      boundarySourceRef.current = null
      boundaryLayerRef.current = null
      colourLayerRef.current = null
      greyLayerRef.current = null
      osmLayerRef.current = null
      geoServerLayerRef.current = null
      locationSourceRef.current = null
      popupOverlayRef.current = null
      popupElementRef.current = null
      boundaryFittedRef.current = false
      setPopupElement(null)
      setMapReady(false)
    }
  }, [])

  useEffect(() => {
    const source = toiletSourceRef.current
    if (!source || !mapReady) return

    const collection = { type: 'FeatureCollection', features: toilets }
    const features = new GeoJSON().readFeatures(collection, {
      dataProjection: WGS84,
      featureProjection: WEB_MERCATOR,
    })
    source.clear(true)
    source.addFeatures(features)
    toiletLayerRef.current?.changed()
  }, [mapReady, toilets])

  useEffect(() => {
    const source = boundarySourceRef.current
    const map = mapRef.current
    if (!source || !mapReady || !map) return

    source.clear(true)
    if (!boundary) return

    const features = new GeoJSON().readFeatures(boundary, {
      dataProjection: WGS84,
      featureProjection: WEB_MERCATOR,
    })
    source.addFeatures(features)
    if (!boundaryFittedRef.current && features.length > 0) {
      const extent = source.getExtent()
      if (extent && !isEmpty(extent)) {
        map.getView().fit(extent, { padding: [55, 45, 50, 45], maxZoom: 13, duration: 250 })
        boundaryFittedRef.current = true
      }
    }
  }, [boundary, mapReady])

  useEffect(() => {
    colourLayerRef.current?.setVisible(basemap === 'colour')
    greyLayerRef.current?.setVisible(basemap === 'grey')
    osmLayerRef.current?.setVisible(basemap === 'osm')
  }, [basemap, mapReady])

  useEffect(() => {
    boundaryLayerRef.current?.setVisible(showBoundary)
  }, [showBoundary, mapReady])

  useEffect(() => {
    geoServerLayerRef.current?.setVisible(showGeoServer)
  }, [showGeoServer, mapReady])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !selectedId) return

    const selected = toilets.find((toilet) => toilet.properties.id === selectedId)
    if (!selected) return

    const coordinate = fromLonLat(selected.geometry.coordinates, WEB_MERCATOR)
    map.getView().animate({ center: coordinate, zoom: Math.max(map.getView().getZoom() ?? 12, 16), duration: 450 })
    popupOverlayRef.current?.setPosition(coordinate)
    setPopupToiletId(selectedId)
    toiletLayerRef.current?.changed()
  }, [selectedId, toilets])

  const locateUser = useCallback(() => {
    if (!navigator.geolocation) {
      onLocationErrorRef.current('Geolocation is not available in this browser.')
      return
    }

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const coordinates: [number, number] = [coords.longitude, coords.latitude]
        locationSourceRef.current?.clear(true)
        locationSourceRef.current?.addFeature(new Feature({
          geometry: new Point(fromLonLat(coordinates, WEB_MERCATOR)),
        }))
        mapRef.current?.getView().animate({
          center: fromLonLat(coordinates, WEB_MERCATOR),
          zoom: 16,
          duration: 450,
        })
        onLocationRef.current(coordinates)
      },
      (error) => {
        onLocationErrorRef.current(
          error.code === error.PERMISSION_DENIED
            ? 'Location access was denied.'
            : 'Could not determine your location.',
        )
      },
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 },
    )
  }, [])

  const popupToilet = toiletsRef.current.find(
    (toilet) => toilet.properties.id === popupToiletId,
  )

  return (
    <>
      <div className="kiel-map" ref={targetRef} aria-label="Interactive map of public toilets in Kiel" />
      <button
        type="button"
        className="map-location-button"
        onClick={locateUser}
        aria-label="Show my location"
        title="Show my location"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2v3m0 14v3M2 12h3m14 0h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z" />
        </svg>
      </button>
      {popupElement && createPortal(
        <div className="map-popup">
          <button type="button" onClick={() => {
            setPopupToiletId(null)
            popupOverlayRef.current?.setPosition(undefined)
          }} aria-label="Close toilet details">×</button>
          {popupToilet && (
            <>
              <strong>{popupToilet.properties.name}</strong>
              {popupToilet.properties.address && <span>{popupToilet.properties.address}</span>}
              <span>
                {popupToilet.properties.accessibility.replaceAll('-', ' ')}
                {popupToilet.properties.fee === 'no' ? ' · Free' : ''}
              </span>
              {popupToilet.properties.osmType && popupToilet.properties.osmId !== null && (
                <a
                  href={`https://www.openstreetmap.org/${popupToilet.properties.osmType}/${popupToilet.properties.osmId}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  View on OpenStreetMap
                </a>
              )}
            </>
          )}
        </div>,
        popupElement,
      )}
    </>
  )
}
