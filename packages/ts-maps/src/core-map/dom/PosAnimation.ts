import type { Point } from '../geometry/Point'
import * as DomUtil from './DomUtil'
import { Evented } from '../core/Events'

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now()
}

export class PosAnimation extends Evented {
  declare _el?: HTMLElement
  declare _inProgress?: boolean
  declare _duration?: number
  declare _easeOutPower?: number
  declare _startPos?: Point
  declare _offset?: Point
  declare _startTime?: number
  declare _lastTime?: number
  declare _animId?: number
  private _boundAnimate = (timestamp?: number): void => this._animate(timestamp)

  run(el: HTMLElement, newPos: Point, duration?: number, easeLinearity?: number): void {
    this.stop()
    this._el = el
    this._inProgress = true
    this._duration = duration ?? 0.25
    this._easeOutPower = 1 / Math.max(easeLinearity ?? 0.5, 0.2)
    this._startPos = DomUtil.getPosition(el)
    this._offset = newPos.subtract(this._startPos)
    this._startTime = undefined
    this._lastTime = undefined
    this.fire('start')
    this._runFrame(0)
    if (this._inProgress)
      this._animId = requestAnimationFrame(this._boundAnimate)
  }

  stop(): void {
    if (!this._inProgress)
      return
    this._step(true, this._lastTime)
    this._complete()
  }

  _animate(timestamp?: number): void {
    if (!this._inProgress)
      return
    const now = typeof timestamp === 'number' ? timestamp : nowMs()
    this._lastTime = now
    if (this._startTime === undefined)
      this._startTime = now
    this._animId = requestAnimationFrame(this._boundAnimate)
    this._step(false, now)
  }

  _step(round?: boolean, timestamp?: number): void {
    const now = typeof timestamp === 'number' ? timestamp : nowMs()
    if (this._startTime === undefined)
      this._startTime = now
    const elapsed = Math.max(0, now - this._startTime)
    const duration = (this._duration as number) * 1000

    if (elapsed < duration) {
      this._runFrame(this._easeOut(elapsed / duration), round)
    }
    else {
      this._runFrame(1)
      this._complete()
    }
  }

  _runFrame(progress: number, round?: boolean): void {
    const pos = (this._startPos as Point).add((this._offset as Point).multiplyBy(progress))
    if (round)
    pos._round()
    DomUtil.setPosition(this._el as HTMLElement, pos)
    this.fire('step')
  }

  _complete(): void {
    if (this._animId !== undefined) {
      cancelAnimationFrame(this._animId)
      this._animId = undefined
    }
    this._inProgress = false
    this.fire('end')
  }

  _easeOut(t: number): number {
    return 1 - (1 - t) ** (this._easeOutPower as number)
  }
}
