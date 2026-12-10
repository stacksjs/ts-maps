import * as DomEvent from '../dom/DomEvent'
import * as DomUtil from '../dom/DomUtil'
import { Map } from '../map/Map'
import { Control } from './Control'

const SAFE_ENTITIES: Record<string, string> = {
  copy: '\u00A9',
  reg: '\u00AE',
  trade: '\u2122',
  mdash: '\u2014',
  ndash: '\u2013',
  middot: '\u00B7',
  nbsp: '\u00A0',
  hellip: '\u2026',
  amp: '&',
}

function decodeSafeEntities(text: string): string {
  return text.replace(/&(copy|reg|trade|mdash|ndash|middot|nbsp|hellip|amp);/gi, (_, name: string) =>
    SAFE_ENTITIES[name.toLowerCase()] ?? _)
}

function escapeHtml(text: string): string {
  return decodeSafeEntities(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Sanitize an attribution string: keep plain text and safe `<a>` links
 * (`http:`/`https:` href, optional `title`/`target`), escaping all other HTML
 * so remote TileJSON or geocoder attribution strings cannot inject scripts or
 * event handlers.
 */
/** The visible text of an attribution: tags dropped, the common entities read. */
function attributionText(raw: string): string {
  return raw
    .replace(/<[^>]*>/g, ' ')
    .replace(/&copy;|&#169;|&#xa9;/gi, '©')
    .replace(/&amp;/gi, '&')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Whether one of `attribs` already names what `prefix` says, as a whole word. */
function creditedBy(prefix: string, attribs: string[]): boolean {
  const name = attributionText(prefix)
  if (!name)
    return false
  const word = new RegExp(`(^|[^\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u')
  return attribs.some(attrib => word.test(attributionText(attrib)))
}

function sanitizeAttribution(raw: string): string {
  if (!raw.includes('<'))
    return escapeHtml(raw)
  const linkRe = /<a\s+([^>]*?)>([\s\S]*?)<\/a>/gi
  let out = ''
  let last = 0
  let match: RegExpExecArray | null
  // eslint-disable-next-line no-cond-assign
  while ((match = linkRe.exec(raw)) !== null) {
    out += escapeHtml(raw.slice(last, match.index))
    last = match.index + match[0].length
    const attrs = match[1]!
    const label = escapeHtml(match[2]!)
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(attrs)
    const href = hrefMatch ? (hrefMatch[1] ?? hrefMatch[2] ?? hrefMatch[3] ?? '').trim() : ''
    let safeHref = ''
    try {
      const parsed = new URL(href)
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:')
        safeHref = parsed.href
    }
    catch {
      // Drop relative or invalid URLs from remote attribution HTML.
    }
    if (!safeHref) {
      out += label
      continue
    }
    const titleMatch = /\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs)
    const title = titleMatch ? (titleMatch[1] ?? titleMatch[2] ?? '') : ''
    const titleAttr = title ? ` title="${escapeHtml(title)}"` : ''
    out += `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer"${titleAttr}>${label}</a>`
  }
  out += escapeHtml(raw.slice(last))
  return out
}

export class AttributionControl extends Control {
  declare _attributions: Record<string, number>

  initialize(options?: any): void {
    super.initialize(options)
    this._attributions = {}
  }

  onAdd(map: any): HTMLElement {
    map.attributionControl = this
    this._container = DomUtil.create('div', 'tsmap-control-attribution')
    DomEvent.disableClickPropagation(this._container)

    for (const layer of Object.values(map._layers) as any[]) {
      if (layer.getAttribution)
      this.addAttribution(layer.getAttribution())
    }

    this._update()
    map.on('layeradd', this._addAttribution, this)
    return this._container
  }

  onRemove(map: any): void {
    map.off('layeradd', this._addAttribution, this)
  }

  _addAttribution(ev: any): void {
    if (ev.layer.getAttribution) {
      this.addAttribution(ev.layer.getAttribution())
      ev.layer.once('remove', () => this.removeAttribution(ev.layer.getAttribution()))
    }
  }

  setPrefix(prefix: string | false): this {
    this.options!.prefix = prefix
    this._update()
    return this
  }

  addAttribution(text: string): this {
    const normalized = text?.trim()
    if (!normalized)
      return this
    if (!this._attributions[normalized])
      this._attributions[normalized] = 0
    this._attributions[normalized]++
    this._update()
    return this
  }

  removeAttribution(text: string): this {
    const normalized = text?.trim()
    if (!normalized)
      return this
    if (this._attributions[normalized]) {
      this._attributions[normalized]--
      this._update()
    }
    return this
  }

  _update(): void {
    if (!this._map)
    return
    const attribs = Object.keys(this._attributions).filter(i => this._attributions[i])
    const prefixAndAttribs: string[] = []
    const prefix = this.options!.prefix
    // The prefix credits the library; when a source already credits the same
    // name (the MapsHQ basemap's "© MapsHQ"), it would only say it twice.
    if (prefix && !creditedBy(prefix, attribs))
    prefixAndAttribs.push(prefix)
    if (attribs.length)
      prefixAndAttribs.push(attribs.map(sanitizeAttribution).join(', '))
    this._container!.innerHTML = prefixAndAttribs.join(' <span aria-hidden="true">|</span> ')
  }
}

AttributionControl.setDefaultOptions({
  position: 'bottomright',
  prefix: '<a target="_blank" rel="noopener noreferrer" href="https://mapshq.org" title="MapsHQ">MapsHQ</a>',
})

Map.mergeOptions( { attributionControl: true })

Map.addInitHook(function (this: any) {
  if (this.options.attributionControl)
  new AttributionControl().addTo(this)
})
