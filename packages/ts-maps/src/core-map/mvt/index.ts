// `ts-maps/mvt`: the vector tile decoder on its own, with no renderer and no
// DOM, so a server or a Worker can read a tile (`decodeVectorTile(bytes)`,
// then `layers[name].feature(i).toGeoJSON(x, y, z)`).
import { Pbf } from '../proto/Pbf'
import { VectorTile } from './VectorTile'

export { Pbf } from '../proto/Pbf'
export { VectorTile } from './VectorTile'
export {
  GEOM_TYPE_NAMES,
  geometryToGeoJSON,
  MVT_GEOM_LINESTRING,
  MVT_GEOM_POINT,
  MVT_GEOM_POLYGON,
  MVT_GEOM_UNKNOWN,
  VectorTileFeature,
} from './VectorTileFeature'
export type {
  GeoJSONFeature,
  GeoJSONGeometry,
  GeoJSONLineString,
  GeoJSONMultiLineString,
  GeoJSONMultiPoint,
  GeoJSONMultiPolygon,
  GeoJSONPoint,
  GeoJSONPolygon,
  GeomType,
  VectorTileProperties,
  VectorTileValue,
} from './VectorTileFeature'
export { VectorTileLayer } from './VectorTileLayer'

/** Decode one Mapbox Vector Tile (v2), already decompressed. */
export function decodeVectorTile(bytes: Uint8Array): VectorTile {
  return new VectorTile(new Pbf(bytes))
}
