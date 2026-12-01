import type { GeocoderProvider } from '../services/types'

/**
 * Show a geocoder's data credit in the map's attribution control, replacing
 * the one shown before. Returns the credit now shown, to pass back next time
 * and to `dropProviderCredit` when the control goes.
 */
export function showProviderCredit(map: any, provider: GeocoderProvider | null | undefined, shown: string | undefined): string | undefined {
  const text = provider?.attribution
  const control = map?.attributionControl
  if (!text || !control || text === shown)
    return shown
  if (shown)
    control.removeAttribution(shown)
  control.addAttribution(text)
  return text
}

/** Take a credit `showProviderCredit` added back out. */
export function dropProviderCredit(map: any, shown: string | undefined): void {
  if (shown)
    map?.attributionControl?.removeAttribution(shown)
}
