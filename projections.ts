import proj4 from 'proj4'
import { register } from 'ol/proj/proj4'

export const WGS84 = 'EPSG:4326'
export const WEB_MERCATOR = 'EPSG:3857'
export const GERMAN_UTM_32 = 'EPSG:4647'

proj4.defs(
  GERMAN_UTM_32,
  '+proj=tmerc +lat_0=0 +lon_0=9 +k=0.9996 +x_0=32500000 +y_0=0 +ellps=GRS80 +units=m +no_defs +type=crs',
)
register(proj4)

export function transformToWgs84(
  coordinate: [number, number],
  sourceCrs: string,
): [number, number] {
  const [longitude, latitude] = proj4(sourceCrs, WGS84, coordinate)
  return [longitude, latitude]
}
