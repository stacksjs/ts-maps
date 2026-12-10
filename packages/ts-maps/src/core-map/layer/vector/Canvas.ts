import * as Util from '../../core/Util'
import * as DomEvent from '../../dom/DomEvent'
import { Bounds } from '../../geometry/Bounds'
import { Renderer } from './Renderer'

const EMPTY_DASH: number[] = []
const DASH_SEP_RE = /[, ]+/

interface Order {
  layer: any
  prev: Order | null
  next: Order | null
}

// Canvas renderer for vector layers.
export class Canvas extends Renderer {
  declare _ctx?: CanvasRenderingContext2D
  declare _ctxScale?: number
  declare _redrawRequest?: number | null
  declare _redrawBounds?: Bounds | null
  declare _drawFirst?: Order | null
  declare _drawLast?: Order | null
  declare _drawing?: boolean
  declare _postponeUpdatePaths?: boolean
  declare _hoveredLayer?: any
  declare _pointerHoverThrottled?: boolean
  declare _pointerHoverThrottleTimeout?: ReturnType<typeof setTimeout>
  declare _paintCache?: Map<string, string>
  declare _lastDash?: number[]

  getEvents(): Record<string, any> {
    const events = super.getEvents()
    events.viewprereset = this._onViewPreReset
    return events
  }

  _onViewPreReset(): void {
    this._postponeUpdatePaths = true
  }

  onAdd(map: any): void {
    super.onAdd(map)
    this._draw()
  }

  onRemove(): void {
    super.onRemove()
    clearTimeout(this._pointerHoverThrottleTimeout as any)
  }

  _initContainer(): void {
    const container = this._container = document.createElement('canvas') as any
    DomEvent.on(container, 'pointermove', this._onPointerMove, this)
    DomEvent.on(container, 'click dblclick pointerdown pointerup contextmenu', this._onClick, this)
    DomEvent.on(container, 'pointerout', this._handlePointerOut, this)
    container._tsmap_disable_events = true
    this._ctx = (container as HTMLCanvasElement).getContext('2d') as CanvasRenderingContext2D
  }

  _destroyContainer(): void {
    if (this._redrawRequest !== undefined && this._redrawRequest !== null)
    cancelAnimationFrame(this._redrawRequest)
    this._redrawRequest = null
    if (this._container) {
      (this._container as HTMLCanvasElement).width = 0;
      (this._container as HTMLCanvasElement).height = 0
    }
    delete this._ctx
    super._destroyContainer()
  }

  _resizeContainer(): any {
    const size = this._blanketSize()
    this._container!.style.width = `${size.x}px`
    this._container!.style.height = `${size.y}px`

    // Cap backing store at 2x DPR (3x costs 9x fill rate for negligible gain).
    const m = this._ctxScale = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
    (this._container as HTMLCanvasElement).width = Math.round(m * size.x);
    (this._container as HTMLCanvasElement).height = Math.round(m * size.y)
    return size
  }

  _updatePaths(): void {
    if (this._postponeUpdatePaths)
    return
    this._redrawBounds = null
    for (const layer of Object.values(this._layers))
    layer._update()
    this._redraw()
  }

  _update(): void {
    if (this._map._animatingZoom && this._bounds)
    return

    const b = this._bounds!
    const s = this._ctxScale as number
    this._ctx!.setTransform(s, 0, 0, s, -b.min.x * s, -b.min.y * s)
    this.fire('update')
  }

  _reset(): void {
    const onSettled = this._onSettled.bind(this)
    onSettled()
    const self = this as any
    self._updateTransform(self._center, self._zoom)
    this._onViewReset()

    if (this._postponeUpdatePaths) {
      this._postponeUpdatePaths = false
      this._updatePaths()
    }
  }

  _initPath(layer: any): void {
    this._updateDashArray(layer)
    this._layers[Util.stamp(layer)] = layer

    const order: Order = { layer, prev: this._drawLast ?? null, next: null }
    if (this._drawLast)
    this._drawLast.next = order
    this._drawLast = order
    this._drawFirst ??= this._drawLast
    layer._order = order
  }

  _addPath(layer: any): void {
    this._requestRedraw(layer)
  }

  _removePath(layer: any): void {
    const order = layer._order as Order
    const next = order.next
    const prev = order.prev

    if (next)
    next.prev = prev
    else
    this._drawLast = prev

    if (prev)
    prev.next = next
    else
    this._drawFirst = next

    delete layer._order
    delete this._layers[Util.stamp(layer)]
    this._requestRedraw(layer)
  }

  _updatePath(layer: any): void {
    this._extendRedrawBounds(layer)
    layer._project()
    layer._update()
    this._requestRedraw(layer)
  }

  _updateStyle(layer: any): void {
    this._updateDashArray(layer)
    this._requestRedraw(layer)
  }

  _updateDashArray(layer: any): void {
    const raw = layer.options.dashArray
    if (typeof raw === 'string') {
      const parts = raw.split(DASH_SEP_RE)
      const parsed: number[] = []
      for (let i = 0; i < parts.length; i++) {
        const n = Number(parts[i])
        if (!Number.isNaN(n))
          parsed.push(n)
      }
      layer.options._dashArray = parsed
    }
    else {
      layer.options._dashArray = raw
    }
  }

  _requestRedraw(layer: any): void {
    if (!this._map)
    return
    this._extendRedrawBounds(layer)
    this._redrawRequest ??= requestAnimationFrame(this._redraw.bind(this))
  }

  _extendRedrawBounds(layer: any): void {
    const pxBounds = layer._pxBounds
    if (pxBounds) {
      const padding = (layer.options.weight ?? 0) + 1
      const minX = pxBounds.min.x - padding
      const minY = pxBounds.min.y - padding
      const maxX = pxBounds.max.x + padding
      const maxY = pxBounds.max.y + padding
      let rb = this._redrawBounds
      if (!rb) {
        rb = this._redrawBounds = new Bounds([minX, minY], [maxX, maxY])
      }
      else {
        if (minX < rb.min.x) rb.min.x = minX
        if (minY < rb.min.y) rb.min.y = minY
        if (maxX > rb.max.x) rb.max.x = maxX
        if (maxY > rb.max.y) rb.max.y = maxY
      }
    }
  }

  _redraw(): void {
    this._redrawRequest = null
    if (this._redrawBounds) {
      this._redrawBounds.min._floor()
      this._redrawBounds.max._ceil()
    }
    this._clear()
    this._draw()
    this._redrawBounds = null
  }

  _clear(): void {
    const bounds = this._redrawBounds
    if (bounds) {
      const size = bounds.getSize()
      this._ctx!.clearRect(bounds.min.x, bounds.min.y, size.x, size.y)
    }
    else {
      this._ctx!.save()
      this._ctx!.setTransform(1, 0, 0, 1, 0, 0)
      this._ctx!.clearRect(0, 0, (this._container as HTMLCanvasElement).width, (this._container as HTMLCanvasElement).height)
      this._ctx!.restore()
    }
  }

  _draw(): void {
    this._paintCache = undefined
    this._lastDash = undefined
    const bounds = this._redrawBounds
    this._ctx!.save()
    if (bounds) {
      const size = bounds.getSize()
      this._ctx!.beginPath()
      this._ctx!.rect(bounds.min.x, bounds.min.y, size.x, size.y)
      this._ctx!.clip()
    }

    this._drawing = true

    for (let order = this._drawFirst; order; order = order.next) {
      const layer = order.layer
      if (!bounds || (layer._pxBounds && layer._pxBounds.intersects(bounds)))
      layer._updatePath()
    }

    this._drawing = false
    this._ctx!.restore()
  }

  _updatePoly(layer: any, closed?: boolean): void {
    if (!this._drawing)
      return
    const parts = layer._parts
    const ctx = this._ctx!
    const len = parts.length
    if (!len)
      return

    ctx.beginPath()

    for (let i = 0; i < len; i++) {
      const p0 = parts[i]
      const plen = p0.length
      if (!plen)
        continue
      ctx.moveTo(p0[0].x, p0[0].y)
      for (let j = 1; j < plen; j++)
        ctx.lineTo(p0[j].x, p0[j].y)
      if (closed)
        ctx.closePath()
    }

    this._fillStroke(ctx, layer)
  }

  _updateCircle(layer: any): void {
    if (!this._drawing || layer._empty())
      return

    const p = layer._point
    const ctx = this._ctx!
    const r = Math.max(Math.round(layer._pxRadius), 1)
    const s = (Math.max(Math.round(layer._pxRadiusY), 1) || r) / r

    if (s !== 1) {
      ctx.save()
      ctx.scale(1, s)
    }

    ctx.beginPath()
    ctx.arc(p.x, p.y / s, r, 0, Math.PI * 2, false)

    if (s !== 1)
      ctx.restore()

    this._fillStroke(ctx, layer)
  }

  _fillStroke(ctx: CanvasRenderingContext2D, layer: any): void {
    const options = layer.options

    if (options.fill && (options.fillOpacity ?? 1) > 0) {
      ctx.globalAlpha = options.fillOpacity
      ctx.fillStyle = this._resolvePaint(options.fillColor ?? options.color)
      ctx.fill(options.fillRule || 'evenodd')
    }

    if (options.stroke && options.weight !== 0 && (options.opacity ?? 1) > 0) {
      if (ctx.setLineDash) {
        const dash = options._dashArray ?? EMPTY_DASH
        if (dash !== this._lastDash) {
          ctx.setLineDash(dash)
          this._lastDash = dash
        }
        ctx.lineDashOffset = Number(options.dashOffset ?? 0)
      }
      ctx.globalAlpha = options.opacity
      ctx.lineWidth = options.weight
      ctx.strokeStyle = this._resolvePaint(options.color)
      ctx.lineCap = options.lineCap
      ctx.lineJoin = options.lineJoin
      ctx.stroke()
    }
  }

  /**
   * A 2D context takes a colour, not CSS: `fillStyle = 'var(--x)'` is ignored
   * and the previous fill is reused. Custom properties are resolved against the
   * canvas element, so they read the same tokens the SVG renderer would. Cached
   * per draw, because a choropleth asks for the same few colours hundreds of
   * times a frame and each lookup is a style recalc; cleared on every redraw so
   * a theme flip is picked up by the next one.
   */
  _resolvePaint(value: any): any {
    if (typeof value !== 'string' || !value.includes('var(') || typeof getComputedStyle !== 'function' || !this._container)
      return value
    const cache = (this._paintCache ??= new Map<string, string>())
    const hit = cache.get(value)
    if (hit !== undefined)
      return hit
    const el = this._container as HTMLElement
    const previous = el.style.color
    el.style.color = value
    const resolved = getComputedStyle(el).color || value
    el.style.color = previous
    cache.set(value, resolved)
    return resolved
  }

  _onClick(e: any): void {
    const point = this._map.pointerEventToLayerPoint(e)
    let clickedLayer: any

    for (let order = this._drawFirst; order; order = order.next) {
      const layer = order.layer
      if (layer.options.interactive && layer._containsPoint(point)) {
        if (!(e.type === 'click' || e.type === 'preclick') || !this._map._draggableMoved(layer))
        clickedLayer = layer
      }
    }
    this._fireEvent(clickedLayer ? [clickedLayer] : false, e)
  }

  _onPointerMove(e: any): void {
    if (!this._map || this._map.dragging.moving() || this._map._animatingZoom)
    return
    const point = this._map.pointerEventToLayerPoint(e)
    this._handlePointerHover(e, point)
  }

  _handlePointerOut(e: any): void {
    const layer = this._hoveredLayer
    if (layer) {
      this._container!.classList.remove('tsmap-interactive')
      this._fireEvent([layer], e, 'pointerout')
      this._hoveredLayer = null
      this._pointerHoverThrottled = false
    }
  }

  _handlePointerHover(e: any, point: any): void {
    if (this._pointerHoverThrottled)
    return

    let candidateHoveredLayer: any
    for (let order = this._drawFirst; order; order = order.next) {
      const layer = order.layer
      if (layer.options.interactive && layer._containsPoint(point))
      candidateHoveredLayer = layer
    }

    if (candidateHoveredLayer !== this._hoveredLayer) {
      this._handlePointerOut(e)
      if (candidateHoveredLayer) {
        this._container!.classList.add('tsmap-interactive')
        this._fireEvent([candidateHoveredLayer], e, 'pointerover')
        this._hoveredLayer = candidateHoveredLayer
      }
    }

    this._fireEvent(this._hoveredLayer ? [this._hoveredLayer] : false, e)

    this._pointerHoverThrottled = true
    this._pointerHoverThrottleTimeout = setTimeout(() => {
      this._pointerHoverThrottled = false
    }, 32)
  }

  _fireEvent(layers: any[] | false, e: any, type?: string): void {
    this._map._fireDOMEvent(e, type || e.type, layers || undefined)
  }

  _bringToFront(layer: any): void {
    const order = layer._order as Order
    if (!order)
    return
    const next = order.next
    const prev = order.prev
    if (next) {
      next.prev = prev
    }
    else {
      return
    }
    if (prev)
    prev.next = next
    else if (next)
    this._drawFirst = next

    order.prev = this._drawLast as Order;
    (this._drawLast as Order).next = order

    order.next = null
    this._drawLast = order

    this._requestRedraw(layer)
  }

  _bringToBack(layer: any): void {
    const order = layer._order as Order
    if (!order)
    return
    const next = order.next
    const prev = order.prev
    if (prev) {
      prev.next = next
    }
    else {
      return
    }
    if (next)
    next.prev = prev
    else if (prev)
    this._drawLast = prev

    order.prev = null
    order.next = this._drawFirst as Order;
    (this._drawFirst as Order).prev = order
    this._drawFirst = order

    this._requestRedraw(layer)
  }
}

Canvas.setDefaultOptions( { tolerance: 0 })
