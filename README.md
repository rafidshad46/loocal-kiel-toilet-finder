# LooCal — Public Toilets in Kiel

A Geographical Web Science project for finding public toilets in Kiel. LooCal uses Next.js 15, React 19, TypeScript, OpenLayers, Proj4, WMS, WFS, GeoJSON, and OpenStreetMap data.

## Run the application

Requirements: Node.js 20.9 or newer and npm.

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Toilet data is delivered by `/api/toilets`; the VG250 Kiel boundary is delivered by `/api/boundary`.

## Data sources and fallback

The toilet API tries the sources in order:

1. **Kiel municipal WFS** — discovers an advertised toilet feature type from GetCapabilities, unless `KIEL_TOILET_WFS_TYPENAME` is set. Invalid, empty, unavailable, or non-WFS responses fall through.
2. **OpenStreetMap Overpass** — retains multiple endpoint fallback and 30-minute caching.
3. **Local snapshot** — `public/toilets-snapshot.geojson`, a dated GeoJSON snapshot queried from Overpass; it is used only when both network sources fail.

The municipal service endpoint returned a Kiel server maintenance page rather than WFS capabilities when checked for this implementation. Therefore the city source is implemented as an optional, guarded primary source but its feature type, attributes, and live toilet records are **not verified**. When the endpoint recovers, the app only adopts a matching feature type if it is advertised or explicitly configured. Attribute fields that cannot be mapped remain available in the `attributes` property; missing accessibility values stay `unknown`.

`/api/toilets` indicates the active source as `city-wfs`, `overpass`, or `snapshot`. Successful upstream responses are cached for 30 minutes. Use the refresh button to reload.

## Map and GIS features

- OpenLayers renders the map and toilet features; Leaflet and React-Leaflet are not used.
- Basemaps: TopPlusOpen colour (`web`), TopPlusOpen greyscale (`web_grau`), and OpenStreetMap.
- The TopPlusOpen WMS endpoint and layer names are configurable using `NEXT_PUBLIC_TOPPLUS_WMS_*`.
- Optional GeoServer WMS overlay remains configurable with `NEXT_PUBLIC_GEOSERVER_WMS_URL` and `NEXT_PUBLIC_GEOSERVER_WMS_LAYER`.
- VG250 boundary layer is retrieved from `vg250:vg250_gem`, filtered by `gen='Kiel'`, and requested in EPSG:4326. It is drawn as a transparent vector polygon and used to fit the initial extent and filter toilet points within Kiel.
- Search, free and wheelchair-accessible filters, selection highlighting and details, geolocation, nearest-toilet distance, selected-coordinate display, refresh, and EPSG:4326 GeoJSON export are supported.
- Accessibility is classified as **Step-free**, **Low barrier**, **Not step-free**, or **Unknown**. Missing values are not interpreted as inaccessible.

## Coordinate reference systems

GeoJSON source and export coordinates use EPSG:4326. OpenLayers displays layers in EPSG:3857 and performs actual geometry reprojection from WGS 84. `src/lib/projections.ts` registers EPSG:4647 using the German zone-numbered UTM 32N definition. If a municipal toilet WFS is configured to return EPSG:4647, set `KIEL_TOILET_WFS_CRS=EPSG:4647` so coordinates are transformed to WGS 84 before normalization. The boundary request explicitly asks VG250 for EPSG:4326. Do not set only a CRS label without transforming coordinates.

## Configuration

Copy `.env.example` to `.env.local` and adjust values if needed. Public `NEXT_PUBLIC_*` settings are included in browser code and must not contain credentials. WFS URLs and type/CRS settings are server-side.

```dotenv
NEXT_PUBLIC_TOPPLUS_WMS_URL=https://sgx.geodatenzentrum.de/wms_topplus_open
NEXT_PUBLIC_TOPPLUS_WMS_COLOUR_LAYER=web
NEXT_PUBLIC_TOPPLUS_WMS_GREY_LAYER=web_grau
VG250_WFS_URL=https://sgx.geodatenzentrum.de/wfs_vg250
KIEL_TOILET_WFS_URL=https://ims.kiel.de/geodatenextern/services/Stadtplan/LHKielWmsWfs/MapServer/WFSServer
```

TopPlusOpen and VG250 capabilities were successfully inspected. The advertised TopPlusOpen layer names include `web` and `web_grau`; VG250 advertises `vg250:vg250_gem` in EPSG:25832. The boundary API requests a transformed EPSG:4326 GeoJSON response. The municipal toilet service was **not verified as available** at implementation time.

## QGIS and GeoServer

Download filtered toilets with **Export as GeoJSON** and open the file in QGIS; it is in EPSG:4326. To display your own GeoServer WMS overlay, publish a layer and set its browser-reachable URL and fully qualified name:

```dotenv
NEXT_PUBLIC_GEOSERVER_WMS_URL=http://localhost:8080/geoserver/kiel/wms
NEXT_PUBLIC_GEOSERVER_WMS_LAYER=kiel:public_toilets
```

Restart Next.js after changing environment variables. A deployed app must use a URL reachable from each user's browser (not `localhost`). GeoServer is optional; the core application does not depend on it.

## Data attribution and limitations

- OpenStreetMap data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), queried via [Overpass API](https://wiki.openstreetmap.org/wiki/Overpass_API); ODbL applies.
- TopPlusOpen WMS: Bundesamt für Kartographie und Geodäsie (BKG).
- VG250 boundary: BKG.
- Feature completeness and accessibility information depend on source data and have not been independently verified. If VG250 is unavailable, the map remains usable but its point-in-boundary filtering is disabled.

The reusable Overpass query is in [`docs/overpass-query.ql`](docs/overpass-query.ql).

## Project structure

```text
src/
  app/
    api/toilets/route.ts      # Source priority and cached toilet response
    api/boundary/route.ts     # VG250 Kiel boundary WFS
    page.tsx                  # Search, filters, source/layer controls, list and export
    globals.css               # Responsive app and OpenLayers styles
  components/map/
    ToiletMap.tsx             # OpenLayers lifecycle, WMS and vector layers
  lib/
    projections.ts            # Proj4 registration and CRS transforms
    spatial.ts                # Boundary inclusion and distance calculations
    toilets.ts                # Shared toilet and boundary types
  services/
    toilets.ts                 # Municipal WFS, Overpass and snapshot normalization
public/
  toilets-snapshot.geojson    # Dated local GeoJSON fallback snapshot
```
