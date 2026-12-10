import type { LaneInfo, LatLngLike, Route, RouteStep, TransportProfile } from './types'
import type { DistanceUnits, Maneuver } from './instructions'
import { Evented } from '../core/Events'
import { formatInstruction, lanesMatter, parseManeuver, spokenInstruction } from './instructions'

/**
 * Turn-by-turn guidance along a route: where you are on it, what is next, how
 * long is left, when to speak, and when you have left it.
 *
 * Feed it positions with `update()` — from the Geolocation API, a simulator,
 * or a recorded trace — and listen for:
 *
 *   - `progress` — every fix: position on the route, distance to the next
 *     maneuver, distance and time remaining, arrival time.
 *   - `step` — the next maneuver changed.
 *   - `instruction` — something to say: early warning, get ready, now.
 *   - `offroute` — the position has left the route; reroute from here.
 *   - `arrive` — at the destination.
 *
 * No map, no DOM: the UI in `TurnByTurn` is one consumer of this, and a test
 * or a server-side replay can be another.
 */

export interface PositionFix extends LatLngLike {
  /** Degrees clockwise from north, when the device knows it. */
  heading?: number | null
  /** Metres per second. */
  speed?: number | null
  /** Horizontal accuracy in metres. */
  accuracy?: number | null
  /** Milliseconds; defaults to now. */
  time?: number
}

export interface NavigationProgress {
  /** The fix, snapped onto the route. */
  location: LatLngLike
  /** The fix as it arrived. */
  raw: PositionFix
  /** How far the fix is from the route, in metres. */
  offRouteDistance: number
  /** Direction of travel along the route here, degrees clockwise from north. */
  heading: number
  /** Metres per second: the fix's own, or estimated from the last two. */
  speed: number
  distanceTraveled: number
  distanceRemaining: number
  /** Seconds. */
  durationRemaining: number
  arrival: Date
  /** The step being driven along. */
  stepIndex: number
  /** The maneuver coming up at the end of it, and the step it leads onto. */
  nextStep: RouteStep | undefined
  nextManeuver: Maneuver
  /** Metres to that maneuver. */
  distanceToManeuver: number
  /** The banner text for it: "Turn right onto Market St". */
  banner: string
  /** The maneuver after next, when it follows closely — Apple's "Then". */
  thenManeuver?: Maneuver
  /**
   * The lanes approaching the next maneuver, when there is a choice to make
   * between them and it is near enough to act on — the lane strip under the
   * banner.
   */
  lanes?: LaneInfo[]
}

export interface NavigatorOptions {
  profile?: TransportProfile
  units?: DistanceUnits
  /** Metres from the route before a fix counts as off it. */
  offRouteThreshold?: number
  /** Metres from the destination that count as arrived. */
  arrivalThreshold?: number
  /** The language instructions are worded in. Default the browser's. */
  locale?: string
}

export interface Instruction {
  /** For the screen. */
  text: string
  /** For the voice. */
  spoken: string
  /** Which announcement of the maneuver this is. */
  stage: 'early' | 'prepare' | 'now'
  stepIndex: number
  distance: number
}

/** How close a maneuver is before its lanes are shown, in metres, by profile. */
const LANE_DISTANCE: Record<TransportProfile, number> = {
  driving: 800,
  cycling: 250,
  walking: 0,
}

/** When to announce a maneuver, in metres before it, by profile. */
const ANNOUNCE: Record<TransportProfile, { early: number, prepare: number, now: number }> = {
  driving: { early: 800, prepare: 250, now: 45 },
  cycling: { early: 300, prepare: 100, now: 20 },
  walking: { early: 150, prepare: 50, now: 12 },
}

/** Local flat projection scale factors, metres per degree, around a reference latitude. */
const KY_METRES = 110540
const RAD_TO_DEG = 180 / Math.PI

export class Navigator extends Evented {
  route: Route
  options: Required<Omit<NavigatorOptions, 'locale'>> & Pick<NavigatorOptions, 'locale'>
  /** The route line, step by step, with each point's distance along it. */
  points: LatLngLike[] = []
  along: number[] = []
  /** Where each step starts along the line. */
  stepStarts: number[] = []
  length = 0
  progress: NavigationProgress | null = null

  _kx = 111320
  _xy: Float64Array = new Float64Array(0)
  _stepShown = -1
  _announced: Set<string> = new Set()
  _offRouteSince: number | null = null
  _offRouteFired = false
  _arrived = false
  _last: { distance: number, time: number } | null = null

  constructor(route: Route, options: NavigatorOptions = {}) {
    super()
    this.options = {
      profile: options.profile ?? 'driving',
      units: options.units ?? 'metric',
      offRouteThreshold: options.offRouteThreshold ?? (options.profile === 'walking' ? 25 : 40),
      arrivalThreshold: options.arrivalThreshold ?? 25,
      locale: options.locale,
    }
    this.route = route
    this.setRoute(route)
  }

  /** Swap in a new route — after a reroute — keeping the announcement state clean. */
  setRoute(route: Route): void {
    this.route = route
    const steps = route.steps.length ? route.steps : [{ distance: route.distance, duration: route.duration, instruction: '', geometry: route.geometry, maneuver: 'depart' }]

    // The line is rebuilt from the steps, so step boundaries fall exactly on
    // it; the overview geometry and the step geometries need not agree.
    const points: LatLngLike[] = []
    const starts: number[] = []
    for (const step of steps) {
      // A step starts where the last one ended; that shared point is kept
      // once, and the step starts on it.
      const first = step.geometry[0]
      const last = points[points.length - 1]
      starts.push(first && last && first.lat === last.lat && first.lng === last.lng ? points.length - 1 : points.length)
      for (const p of step.geometry) {
        const last = points[points.length - 1]
        if (!last || last.lat !== p.lat || last.lng !== p.lng)
          points.push(p)
      }
    }
    if (points.length < 2)
      points.push(...route.geometry)

    const lat0 = points[0]?.lat ?? 0
    const kx = 111320 * Math.cos((lat0 * Math.PI) / 180)
    this._kx = kx
    this.points = points
    const n = points.length
    const xy = new Float64Array(n * 2)
    for (let i = 0; i < n; i++) {
      const pt = points[i]!
      xy[i * 2] = pt.lng * kx
      xy[i * 2 + 1] = pt.lat * KY_METRES
    }
    this._xy = xy
    const along: number[] = new Array(n)
    if (n > 0)
      along[0] = 0
    for (let i = 1; i < n; i++) {
      const dx = xy[i * 2]! - xy[(i - 1) * 2]!
      const dy = xy[i * 2 + 1]! - xy[(i - 1) * 2 + 1]!
      along[i] = along[i - 1]! + Math.sqrt(dx * dx + dy * dy)
    }
    this.along = along
    this.length = n > 0 ? along[n - 1]! : 0
    this.stepStarts = starts.map(i => along[Math.min(i, Math.max(0, n - 1))] ?? 0)

    this._stepShown = -1
    this._announced.clear()
    this._offRouteSince = null
    this._offRouteFired = false
    this._arrived = false
    this._last = null
    this.progress = null
  }

  get steps(): RouteStep[] {
    return this.route.steps
  }

  /** The point on the route at a distance along it, with the heading there. */
  pointAt(distance: number): { location: LatLngLike, heading: number } {
    const along = this.along
    const n = along.length
    const d = distance < 0 ? 0 : distance > this.length ? this.length : distance
    // Binary search for the first index `i >= 1` where `along[i] >= d`.
    let lo = 1
    let hi = n - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (along[mid]! < d)
        lo = mid + 1
      else
        hi = mid
    }
    const i = lo
    const a = this.points[i - 1]!
    const b = this.points[i] ?? a
    const aPrev = along[i - 1] ?? 0
    const span = (along[i] ?? 0) - aPrev
    const t = span > 0 ? (d - aPrev) / span : 0
    const xy = this._xy
    const ai = (i - 1) * 2
    const bi = i < n ? i * 2 : ai
    return {
      location: { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t },
      heading: (Math.atan2(xy[bi]! - xy[ai]!, xy[bi + 1]! - xy[ai + 1]!) * RAD_TO_DEG + 360) % 360,
    }
  }

  /**
   * Where a fix falls on the route. Searched near where the last fix was
   * first — a route that doubles back past itself would otherwise let a fix
   * jump to the wrong pass.
   */
  snap(fix: LatLngLike): { distance: number, offset: number } {
    const px = fix.lng * this._kx
    const py = fix.lat * KY_METRES
    const along = this.along
    const xy = this._xy
    const n = this.points.length

    const searchRange = (startIdx: number, endIdx: number): { distance: number, offset: number } => {
      let bestDist2 = Infinity
      let bestSeg = -1
      let bestT = 0
      let bestLen2 = 0
      for (let i = startIdx; i < endIdx; i++) {
        const ai = (i - 1) * 2
        const ax = xy[ai]!
        const ay = xy[ai + 1]!
        const dx = xy[ai + 2]! - ax
        const dy = xy[ai + 3]! - ay
        const len2 = dx * dx + dy * dy
        let t = 0
        if (len2 > 0) {
          t = ((px - ax) * dx + (py - ay) * dy) / len2
          if (t < 0) t = 0
          else if (t > 1) t = 1
        }
        const ex = px - (ax + dx * t)
        const ey = py - (ay + dy * t)
        const d2 = ex * ex + ey * ey
        if (d2 < bestDist2) {
          bestDist2 = d2
          bestSeg = i
          bestT = t
          bestLen2 = len2
        }
      }
      if (bestSeg < 0)
        return { distance: 0, offset: Infinity }
      return {
        distance: along[bestSeg - 1]! + Math.sqrt(bestLen2) * bestT,
        offset: Math.sqrt(bestDist2),
      }
    }

    if (this._last && n > 1) {
      const from = this._last.distance - 60
      const to = this._last.distance + 600
      // Binary search start index where along[i] >= from.
      let lo = 1
      let hi = n
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (along[mid]! < from)
          lo = mid + 1
        else
          hi = mid
      }
      // Binary search end index (exclusive) where along[i - 1] <= to.
      let eLo = lo
      let eHi = n
      while (eLo < eHi) {
        const mid = (eLo + eHi) >> 1
        if (along[mid - 1]! <= to)
          eLo = mid + 1
        else
          eHi = mid
      }
      const near = searchRange(lo, eLo)
      if (near.offset < this.options.offRouteThreshold)
        return near
    }
    return searchRange(1, n)
  }

  /** Feed a position. Returns the progress it produced. */
  update(fix: PositionFix): NavigationProgress {
    const time = fix.time ?? Date.now()
    const { distance, offset } = this.snap(fix)

    // Speed: the device's, or distance over time along the route.
    let speed = typeof fix.speed === 'number' && fix.speed >= 0 ? fix.speed : 0
    if (!(speed > 0) && this._last && time > this._last.time)
      speed = Math.max(0, (distance - this._last.distance) / ((time - this._last.time) / 1000))
    this._last = { distance, time }

    const stepIndex = this._stepAt(distance)
    const next = this.route.steps[stepIndex + 1]
    const stepEnd = this.stepStarts[stepIndex + 1] ?? this.length
    const distanceToManeuver = Math.max(0, stepEnd - distance)
    const nextManeuver = parseManeuver(next?.maneuver ?? 'arrive', next?.exit)
    const after = this.route.steps[stepIndex + 2]
    const afterGap = (this.stepStarts[stepIndex + 2] ?? this.length) - stepEnd
    // Apple shows "Then ↰" when a second maneuver follows the next closely.
    const thenManeuver = after && afterGap < (this.options.profile === 'walking' ? 40 : 150)
      ? parseManeuver(after.maneuver, after.exit)
      : undefined

    const distanceRemaining = Math.max(0, this.length - distance)
    const durationRemaining = this._durationFrom(distance, stepIndex)
    const snappedAt = this.pointAt(distance)

    const progress: NavigationProgress = {
      location: snappedAt.location,
      raw: fix,
      offRouteDistance: offset,
      heading: snappedAt.heading,
      speed,
      distanceTraveled: distance,
      distanceRemaining,
      durationRemaining,
      arrival: new Date(time + durationRemaining * 1000),
      stepIndex,
      nextStep: next,
      nextManeuver,
      distanceToManeuver,
      banner: formatInstruction(nextManeuver, { name: next?.name, abbreviate: true, locale: this.options.locale }),
      thenManeuver,
      lanes: lanesMatter(next?.lanes) && distanceToManeuver <= LANE_DISTANCE[this.options.profile] ? next!.lanes : undefined,
    }
    this.progress = progress

    if (stepIndex !== this._stepShown) {
      this._stepShown = stepIndex
      this.fire('step', { progress })
    }

    // Leaving the route: well off it, for more than a moment. One reading is
    // GPS noise; a few seconds of them is a wrong turn.
    const threshold = Math.max(this.options.offRouteThreshold, (fix.accuracy ?? 0) * 1.5)
    if (offset > threshold) {
      this._offRouteSince ??= time
      if (!this._offRouteFired && time - this._offRouteSince >= 3000) {
        this._offRouteFired = true
        this.fire('offroute', { progress })
      }
    }
    else {
      this._offRouteSince = null
      this._offRouteFired = false
    }

    if (!this._arrived && offset <= threshold && distanceRemaining <= this.options.arrivalThreshold) {
      this._arrived = true
      this.fire('arrive', { progress })
    }
    else if (!this._offRouteFired) {
      this._announce(progress)
    }

    this.fire('progress', { progress })
    return progress
  }

  /** The step whose stretch of road a distance falls on. */
  _stepAt(distance: number): number {
    let i = 0
    while (i + 1 < this.stepStarts.length && this.stepStarts[i + 1]! <= distance)
      i++
    return i
  }

  /** Seconds left: the rest of this step pro rata, and every step after. */
  _durationFrom(distance: number, stepIndex: number): number {
    const steps = this.route.steps
    if (!steps.length)
      return this.length > 0 ? this.route.duration * (1 - distance / this.length) : 0
    const start = this.stepStarts[stepIndex] ?? 0
    const end = this.stepStarts[stepIndex + 1] ?? this.length
    const fraction = end > start ? (end - distance) / (end - start) : 0
    let total = (steps[stepIndex]?.duration ?? 0) * Math.max(0, Math.min(1, fraction))
    for (let i = stepIndex + 1; i < steps.length; i++)
      total += steps[i]!.duration
    return total
  }

  /**
   * Speak each maneuver up to three times: early, on a stretch long enough to
   * give warning; again to get ready; and as it happens. Each stage is said
   * once, and saying a more urgent one retires any less urgent one not yet
   * said — arriving late at a maneuver gets "now", not a stale "in 800 m".
   */
  _announce(progress: NavigationProgress): void {
    const next = progress.nextStep
    if (!next)
      return
    const thresholds = ANNOUNCE[this.options.profile]
    const stepLength = (this.stepStarts[progress.stepIndex + 1] ?? this.length) - (this.stepStarts[progress.stepIndex] ?? 0)
    const d = progress.distanceToManeuver
    // Most urgent first.
    const stages: Array<[Instruction['stage'], number]> = [['now', thresholds.now], ['prepare', thresholds.prepare], ['early', thresholds.early]]

    for (let i = 0; i < stages.length; i++) {
      const [stage, at] = stages[i]!
      if (d > at)
        continue
      // On a stretch shorter than the early warning's distance, the warning
      // would land right on top of the previous maneuver; "get ready" covers
      // it.
      if (stage === 'early' && stepLength < at * 1.2)
        return
      const key = `${progress.stepIndex}:${stage}`
      if (this._announced.has(key))
        return
      for (let j = i; j < stages.length; j++)
        this._announced.add(`${progress.stepIndex}:${stages[j]![0]}`)

      // A ride or a walk on a transit route says what it is in its own
      // words: "Take the N Judah toward Ocean Beach, 6 stops".
      const own = next.transit || next.maneuver === 'walk' ? next.instruction : undefined
      const instruction: Instruction = {
        text: own ?? formatInstruction(progress.nextManeuver, { name: next.name, locale: this.options.locale }),
        // Which lane to be in is said with the warnings, while there is
        // still time to change lanes; not at the turn itself.
        spoken: own ?? spokenInstruction(progress.nextManeuver, next.name, stage === 'now' ? undefined : d, this.options.units, this.options.profile === 'walking' ? undefined : next.lanes, this.options.locale),
        stage,
        stepIndex: progress.stepIndex,
        distance: d,
      }
      this.fire('instruction', { instruction, progress })
      return
    }
  }
}
