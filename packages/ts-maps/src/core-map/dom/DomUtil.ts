import * as DomEvent from './DomEvent'
import { Point } from '../geometry/Point'

export function get(id: string | HTMLElement): HTMLElement | null {
  return typeof id === 'string' ? document.getElementById(id) : id
}

export function create < K extends keyof HTMLElementTagNameMap > (tagName: K, className?: string, container?: HTMLElement | null): HTMLElementTagNameMap[K]
export function create(tagName: string, className?: string, container?: HTMLElement | null): HTMLElement
export function create(tagName: string, className?: string, container?: HTMLElement | null): HTMLElement {
  const el = document.createElement(tagName)
  el.className = className ?? ''
  container?.appendChild(el)
  return el
}

export function toFront(el: Element): void {
  const parent = el.parentNode
  if (parent && parent.lastChild !== el)
  parent.appendChild(el)
}

export function toBack(el: Element): void {
  const parent = el.parentNode
  if (parent && parent.firstChild !== el)
  parent.insertBefore(el, parent.firstChild)
}

export function setTransform(el: HTMLElement, offset?: Point | null, scale?: number, rotation?: number, pitch?: number): void {
  const pos = offset ?? new Point(0, 0)
  // Order is load-bearing. CSS applies transforms right-to-left to a local
  // point (inner-most is applied first), so the string
  //   translate3d → rotateX(pitch) → rotate(bearing) → scale
  // means: a local point is first scaled, then bearing-rotated around the
  // element's Z axis, then pitch-tilted around the SCREEN X axis (because
  // rotateX happens in the parent's frame AFTER the bearing spin is baked
  // in), then translated. This matches Mapbox: pitch tilts the post-bearing
  // plane toward the viewer, regardless of the map's bearing.
  const rotationPart = rotation ? ` rotate(${rotation}deg)` : ''
  const pitchPart = pitch ? ` rotateX(${pitch}deg)` : ''
  const scalePart = scale ? ` scale(${scale})` : ''
  const next = `translate3d(${pos.x}px,${pos.y}px,0)${pitchPart}${rotationPart}${scalePart}`
  if (el.style.transform !== next)
    el.style.transform = next
}

const positions = new WeakMap < Element, Point > ()
const rotations = new WeakMap < Element, number > ()
const pitches = new WeakMap < Element, number > ()
const cameras = new WeakMap < Element, string > ()

/**
 * Pin a camera transform to an element, applied after its position by every
 * later `setPosition` — including the ones a drag or a pan animation makes,
 * which know nothing about the camera.
 *
 * The map pane uses this for bearing and pitch together: a perspective tilt
 * needs `perspective()` and a depth offset alongside the rotations, more than
 * the bearing/pitch pair below can say. Pass `null` to go back to that pair.
 */
export function setCamera(el: HTMLElement, transform: string | null): void {
  if (transform === null)
    cameras.delete(el)
  else
    cameras.set(el, transform)
  setPosition(el, positions.get(el) ?? new Point(0, 0))
}

export function setPosition(el: HTMLElement, point: Point, rotation?: number, pitch?: number): void {
  positions.set(el, point)
  const camera = cameras.get(el)
  if (camera !== undefined) {
    const next = `translate3d(${point.x}px,${point.y}px,0)${camera ? ` ${camera}` : ''}`
    if (el.style.transform !== next)
      el.style.transform = next
    return
  }
  if (rotation !== undefined)
  rotations.set(el, rotation)
  if (pitch !== undefined)
  pitches.set(el, pitch)
  const storedRotation = rotation ?? rotations.get(el) ?? 0
  const storedPitch = pitch ?? pitches.get(el) ?? 0
  setTransform(el, point, undefined, storedRotation || undefined, storedPitch || undefined)
}

export function getPosition(el: HTMLElement): Point {
  return positions.get(el) ?? new Point(0, 0)
}

const documentStyle: any = typeof document === 'undefined' ? {} : document.documentElement.style
const userSelectProp = ['userSelect', 'WebkitUserSelect'].find(prop => prop in documentStyle) as string
let prevUserSelect: string | undefined

export function disableTextSelection(): void {
  const value = documentStyle[userSelectProp]
  if (value === 'none')
  return
  prevUserSelect = value
  documentStyle[userSelectProp] = 'none'
}

export function enableTextSelection(): void {
  if (typeof prevUserSelect === 'undefined')
  return
  documentStyle[userSelectProp] = prevUserSelect
  prevUserSelect = undefined
}

export function disableImageDrag(): void {
  DomEvent.on(window, 'dragstart', DomEvent.preventDefault)
}

export function enableImageDrag(): void {
  DomEvent.off(window, 'dragstart', DomEvent.preventDefault)
}

let _outlineElement: HTMLElement | undefined
let _outlineStyle: string | undefined

export function preventOutline(element: HTMLElement): void {
  let el: any = element
  while (el.tabIndex === -1) {
    el = el.parentNode
  }
  if (!el.style)
  return
  restoreOutline()
  _outlineElement = el
  _outlineStyle = el.style.outlineStyle
  el.style.outlineStyle = 'none'
  DomEvent.on(window, 'keydown', restoreOutline)
}

export function restoreOutline(): void {
  if (!_outlineElement)
  return
  _outlineElement.style.outlineStyle = _outlineStyle as string
  _outlineElement = undefined
  _outlineStyle = undefined
  DomEvent.off(window, 'keydown', restoreOutline)
}

export function getSizedParentNode(element: HTMLElement): HTMLElement {
  let el: any = element
  do {
    el = el.parentNode
  } while ((!el.offsetWidth || !el.offsetHeight) && el !== document.body)
  return el
}

export interface ScaleInfo {
  x: number
  y: number
  boundingClientRect: DOMRect
}

export function getScale(element: HTMLElement): ScaleInfo {
  const rect = element.getBoundingClientRect()
  const ow = element.offsetWidth
  const oh = element.offsetHeight
  return {
    x: ow > 0 ? (rect.width / ow || 1) : 1,
    y: oh > 0 ? (rect.height / oh || 1) : 1,
    boundingClientRect: rect,
  }
}
