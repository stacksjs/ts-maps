// Built-in basemap styles. See `basemap.ts` for why these are functions.

export { dark, delivery, light } from './basemap'
export type { BasemapFonts, BasemapStyleOptions, DeliveryStyleOptions, SourceLayerKey } from './basemap'
export { MAPSHQ_TILES_URL, mapshq, mapshqRequestHeaders } from './mapshq'
export type { MapsHQStyleOptions } from './mapshq'
export { transit, TRANSIT_COLORS } from './transit'
export { ESRI_WORLD_IMAGERY, ESRI_WORLD_IMAGERY_ATTRIBUTION, hybrid, satellite } from './imagery'
export type { ImageryOptions } from './imagery'
export { DARK, DELIVERY_DARK, DELIVERY_LIGHT, LIGHT } from './palette'
export type { Palette } from './palette'
export { resolveTileJSON } from './tilejson'
export type { ResolvedTileJSON, ResolveTileJSONOptions } from './tilejson'
