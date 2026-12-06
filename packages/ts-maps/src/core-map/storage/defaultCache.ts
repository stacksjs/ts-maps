/**
 * Process-wide default `TileCache` singleton. Split into its own module so
 * `cachedFetch` and `offlineRegion` can both rely on the same instance
 * without creating a circular import through the storage barrel.
 */
import { TileCache } from './TileCache'

const DEFAULT_MAX_BYTES = 64 * 1024 * 1024
const DEFAULT_MAX_ENTRIES = 1024

let _instance: TileCache | undefined

export function getDefaultCache(): TileCache {
  if (!_instance)
    _instance = new TileCache({ maxBytes: DEFAULT_MAX_BYTES, maxEntries: DEFAULT_MAX_ENTRIES })
  return _instance
}

export async function resetDefaultCache(): Promise<void> {
  if (_instance) {
    await _instance.close()
    _instance = undefined
  }
}
