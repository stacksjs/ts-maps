import { Transformation } from '../../geometry/Transformation'
import { NATURAL_EARTH_MAX_X, NaturalEarth } from '../projection/Projection.NaturalEarth'
import { EarthCRS } from './EarthCRS'

/**
 * Natural Earth I coordinate reference system for world choropleths and
 * cartographic overview maps. Uses isotropic scaling so continent shapes and
 * relative areas stay balanced at every zoom level.
 */
export class NaturalEarthCRS extends EarthCRS {
  static code = 'NaturalEarth'
  static projection: any = NaturalEarth
  static transformation: Transformation = new Transformation(1 / NATURAL_EARTH_MAX_X, 1, -1 / NATURAL_EARTH_MAX_X, 0.5)
}
