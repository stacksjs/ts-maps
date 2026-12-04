import { DivIcon } from './DivIcon'

export interface CalloutIconOptions {
  /** Primary bold headline (e.g. restaurant or stop name). */
  title: string
  /** Optional secondary status line (e.g. "Preparing", "Arriving now"). */
  subtitle?: string
  /** Optional trusted HTML for a leading icon/badge inside the card. */
  iconHtml?: string
  /** Where the card floats relative to the anchor pin. Default `'top'`. */
  placement?: 'top' | 'top-left' | 'top-right'
  /** Render the anchored target dot/pin beneath the callout. Default `true`. */
  showPin?: boolean
  /** Shape of the anchored pin when `showPin` is true. Default `'dot'`. */
  pinVariant?: 'dot' | 'pin'
  /** Optional extra CSS class names on the icon wrapper. */
  className?: string
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll('\'', '&#39;')
}

/**
 * A marker-anchored floating status callout card.
 *
 * Anchors directly to a coordinate on the map (with an optional circular pin
 * right on the anchor point), so the card pans and zooms smoothly with the
 * place it labels instead of floating statically over the container.
 */
export class CalloutIcon extends DivIcon {
  constructor(options: CalloutIconOptions) {
    const placement = options.placement ?? 'top'
    const showPin = options.showPin !== false
    const pinVariant = options.pinVariant ?? 'dot'
    const isStemPin = showPin && pinVariant === 'pin'

    const iconPart = options.iconHtml
      ? `<span class="tsmap-callout-glyph" aria-hidden="true">${options.iconHtml}</span>`
      : ''
    const subtitlePart = options.subtitle
      ? `<span class="tsmap-callout-subtitle">${escapeHtml(options.subtitle)}</span>`
      : ''
    const cardHtml = `<span class="tsmap-callout-card tsmap-callout-${placement}">${iconPart}<span class="tsmap-callout-copy"><span class="tsmap-callout-title">${escapeHtml(options.title)}</span>${subtitlePart}</span></span>`
    const pinHtml = showPin
      ? (isStemPin
          ? '<span class="tsmap-pin-stem-wrap" aria-hidden="true"><span class="tsmap-pin-ground"></span><span class="tsmap-pin-stem"></span><span class="tsmap-pin-head"></span></span>'
          : '<span class="tsmap-pin-dot" aria-hidden="true"></span>')
      : ''

    const extra = options.className ? ` ${options.className}` : ''
    super({
      className: `tsmap-callout-icon${extra}`,
      html: `${cardHtml}${pinHtml}`,
      iconSize: isStemPin ? [28, 34] : [18, 18],
      iconAnchor: isStemPin ? [14, 33] : [9, 9],
    })
  }
}

export function calloutIcon(options: CalloutIconOptions): CalloutIcon {
  return new CalloutIcon(options)
}
