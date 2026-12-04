import { DivIcon } from './DivIcon'

export interface PinIconOptions {
  /**
   * `'pin'` draws a circular head with an inner dot and short stem anchored at
   * its tip (checkout / address pins). `'dot'` draws a compact circular target
   * ring anchored at its centre (restaurant / stop markers). Default `'pin'`.
   */
  variant?: 'pin' | 'dot'
  /** Override outer ink colour (defaults to theme-aware `--tsmap-pin-bg`). */
  color?: string
  /** Override inner core dot colour (defaults to `--tsmap-pin-core`). */
  coreColor?: string
  /** Optional extra CSS class names on the icon wrapper. */
  className?: string
}

function pinStyleAttr(color?: string, coreColor?: string): string {
  const vars: string[] = []
  if (color)
    vars.push(`--tsmap-pin-bg:${color}`)
  if (coreColor)
    vars.push(`--tsmap-pin-core:${coreColor}`)
  return vars.length > 0 ? ` style="${vars.join(';')}"` : ''
}

/**
 * Clean architectural pin or target-dot marker icon.
 *
 * Pure CSS geometry so it renders sharp at any pixel ratio and follows
 * light/dark map themes automatically without external assets.
 */
export class PinIcon extends DivIcon {
  constructor(options: PinIconOptions = {}) {
    const variant = options.variant ?? 'pin'
    const isDot = variant === 'dot'
    const styleAttr = pinStyleAttr(options.color, options.coreColor)
    const html = isDot
      ? `<span class="tsmap-pin-dot"${styleAttr} aria-hidden="true"></span>`
      : `<span class="tsmap-pin-stem-wrap"${styleAttr} aria-hidden="true"><span class="tsmap-pin-ground"></span><span class="tsmap-pin-stem"></span><span class="tsmap-pin-head"></span></span>`
    const extra = options.className ? ` ${options.className}` : ''
    super({
      className: `tsmap-pin-icon tsmap-pin-icon-${variant}${extra}`,
      html,
      iconSize: isDot ? [18, 18] : [28, 34],
      iconAnchor: isDot ? [9, 9] : [14, 33],
    })
  }
}

export function pinIcon(options?: PinIconOptions): PinIcon {
  return new PinIcon(options)
}
