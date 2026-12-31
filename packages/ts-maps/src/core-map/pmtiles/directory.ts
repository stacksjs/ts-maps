// PMTiles v3 directories — in-house, zero-dep.
// Independent TypeScript implementation of the directory encoding in
// https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md.
//
// A directory is a sorted list of entries, each saying "tile ids
// [tileId, tileId + runLength) live at bytes [offset, offset + length)":
//
//   interface Entry { tileId, offset, length, runLength }
//
// Two tricks keep it small:
//
// - **Run lengths.** A run of identical tiles — the open ocean at zoom 14 is
//   millions of copies of one empty-water tile — is a single entry. `runLength`
//   is how many consecutive ids share the bytes.
// - **Leaf pointers.** An entry with `runLength === 0` does not point at tile
//   data at all: it points at another directory (a *leaf*) covering the ids
//   from `tileId` up to the next entry. The root stays under 16 KiB however big
//   the archive gets; a planet archive is root → leaves, never deeper than that
//   in practice (the spec allows a depth of 3).
//
// On the wire the entries are stored column by column, each column as varints,
// which turns the sorted, mostly-adjacent values into tiny deltas:
//
//   numEntries
//   tileId    × n   delta from the previous entry's tileId
//   runLength × n
//   length    × n
//   offset    × n   0 = "immediately after the previous entry's bytes",
//                   otherwise offset + 1
//
// The `offset + 1` convention exists because the common case in a clustered
// archive is "contiguous with the previous tile", which then costs one byte.
// The whole blob is then compressed with the header's `internalCompression`.

import { Pbf } from '../proto/Pbf'

export interface Entry {
  tileId: number
  /** Byte offset — into tile data, or into the leaf section when `runLength === 0`. */
  offset: number
  length: number
  /** Consecutive tile ids sharing these bytes; `0` marks a leaf-directory pointer. */
  runLength: number
}

/**
 * Structure-of-Arrays representation of a decoded PMTiles directory.
 *
 * Uses 24 bytes per entry in contiguous typed arrays instead of ~90 bytes of
 * JS objects + HeapNumbers, cutting Worker/server RAM by ~4x and eliminating
 * per-entry GC scanning on large planet archives.
 */
export interface CompactDirectory {
  readonly count: number
  readonly tileIds: Float64Array
  readonly offsets: Float64Array
  readonly lengths: Uint32Array
  readonly runLengths: Uint32Array
}

let slowVarintPos = 0

function readVarintSlow(bytes: Uint8Array, startPos: number): number {
  const pbf = new Pbf(bytes)
  pbf.pos = startPos
  let value: number
  try {
    value = pbf.readVarint()
  }
  catch {
    value = Number.NaN
  }
  slowVarintPos = pbf.pos
  if (slowVarintPos > bytes.length || Number.isNaN(value))
    throw new RangeError('PMTiles: directory is truncated')
  return value
}

/** Decode an (already decompressed) directory into compact typed arrays. */
export function decodeCompactDirectory(bytes: Uint8Array): CompactDirectory {
  const len = bytes.length
  let pos = 0

  // Keep `pos` strictly uncaptured by closures so the JIT holds it in a register.
  let count: number
  if (pos >= len)
    throw new RangeError('PMTiles: directory is truncated')
  let b = bytes[pos++]!
  if (b < 0x80) {
    count = b
  }
  else {
    let v = b & 0x7F
    if (pos >= len)
      throw new RangeError('PMTiles: directory is truncated')
    b = bytes[pos++]!
    if (b < 0x80) {
      count = v | (b << 7)
    }
    else {
      v |= (b & 0x7F) << 7
      if (pos >= len)
        throw new RangeError('PMTiles: directory is truncated')
      b = bytes[pos++]!
      if (b < 0x80) {
        count = v | (b << 14)
      }
      else {
        count = readVarintSlow(bytes, pos - 3)
        pos = slowVarintPos
      }
    }
  }

  // Every entry costs at least four varint bytes; a count that cannot fit is
  // corruption, and refusing it here avoids a giant allocation.
  if (count * 4 > len)
    throw new RangeError(`PMTiles: directory claims ${count} entries in ${len} bytes`)

  const tileIds = new Float64Array(count)
  const offsets = new Float64Array(count)
  const lengths = new Uint32Array(count)
  const runLengths = new Uint32Array(count)

  let lastId = 0
  for (let i = 0; i < count; i++) {
    if (pos >= len)
      throw new RangeError('PMTiles: directory is truncated')
    let delta: number
    b = bytes[pos++]!
    if (b < 0x80) {
      delta = b
    }
    else {
      let v = b & 0x7F
      if (pos >= len)
        throw new RangeError('PMTiles: directory is truncated')
      b = bytes[pos++]!
      if (b < 0x80) {
        delta = v | (b << 7)
      }
      else {
        v |= (b & 0x7F) << 7
        if (pos >= len)
          throw new RangeError('PMTiles: directory is truncated')
        b = bytes[pos++]!
        if (b < 0x80) {
          delta = v | (b << 14)
        }
        else {
          delta = readVarintSlow(bytes, pos - 3)
          pos = slowVarintPos
        }
      }
    }
    lastId += delta
    tileIds[i] = lastId
  }

  for (let i = 0; i < count; i++) {
    if (pos >= len)
      throw new RangeError('PMTiles: directory is truncated')
    let val: number
    b = bytes[pos++]!
    if (b < 0x80) {
      val = b
    }
    else {
      let v = b & 0x7F
      if (pos >= len)
        throw new RangeError('PMTiles: directory is truncated')
      b = bytes[pos++]!
      if (b < 0x80) {
        val = v | (b << 7)
      }
      else {
        v |= (b & 0x7F) << 7
        if (pos >= len)
          throw new RangeError('PMTiles: directory is truncated')
        b = bytes[pos++]!
        if (b < 0x80) {
          val = v | (b << 14)
        }
        else {
          val = readVarintSlow(bytes, pos - 3)
          pos = slowVarintPos
        }
      }
    }
    runLengths[i] = val
  }

  for (let i = 0; i < count; i++) {
    if (pos >= len)
      throw new RangeError('PMTiles: directory is truncated')
    let val: number
    b = bytes[pos++]!
    if (b < 0x80) {
      val = b
    }
    else {
      let v = b & 0x7F
      if (pos >= len)
        throw new RangeError('PMTiles: directory is truncated')
      b = bytes[pos++]!
      if (b < 0x80) {
        val = v | (b << 7)
      }
      else {
        v |= (b & 0x7F) << 7
        if (pos >= len)
          throw new RangeError('PMTiles: directory is truncated')
        b = bytes[pos++]!
        if (b < 0x80) {
          val = v | (b << 14)
        }
        else {
          val = readVarintSlow(bytes, pos - 3)
          pos = slowVarintPos
        }
      }
    }
    lengths[i] = val
  }

  for (let i = 0; i < count; i++) {
    if (pos >= len)
      throw new RangeError('PMTiles: directory is truncated')
    let value: number
    b = bytes[pos++]!
    if (b < 0x80) {
      value = b
    }
    else {
      let v = b & 0x7F
      if (pos >= len)
        throw new RangeError('PMTiles: directory is truncated')
      b = bytes[pos++]!
      if (b < 0x80) {
        value = v | (b << 7)
      }
      else {
        v |= (b & 0x7F) << 7
        if (pos >= len)
          throw new RangeError('PMTiles: directory is truncated')
        b = bytes[pos++]!
        if (b < 0x80) {
          value = v | (b << 14)
        }
        else {
          value = readVarintSlow(bytes, pos - 3)
          pos = slowVarintPos
        }
      }
    }
    if (value === 0) {
      if (i === 0)
        throw new Error('Corrupt PMTiles directory: first entry cannot use relative offset 0')
      offsets[i] = offsets[i - 1]! + lengths[i - 1]!
    }
    else {
      offsets[i] = value - 1
    }
  }

  return { count, tileIds, offsets, lengths, runLengths }
}

/** Decode an (already decompressed) directory. */
export function decodeDirectory(bytes: Uint8Array): Entry[] {
  const compact = decodeCompactDirectory(bytes)
  const entries: Entry[] = Array.from({ length: compact.count })
  for (let i = 0; i < compact.count; i++) {
    entries[i] = {
      tileId: compact.tileIds[i]!,
      offset: compact.offsets[i]!,
      length: compact.lengths[i]!,
      runLength: compact.runLengths[i]!,
    }
  }
  return entries
}

/** Encode `entries` (sorted by tileId) into the uncompressed wire form. */
export function encodeDirectory(entries: readonly Entry[]): Uint8Array {
  const pbf = new Pbf()
  pbf.writeVarint(entries.length)
  let lastId = 0
  for (const entry of entries) {
    pbf.writeVarint(entry.tileId - lastId)
    lastId = entry.tileId
  }
  for (const entry of entries)
    pbf.writeVarint(entry.runLength)
  for (const entry of entries)
    pbf.writeVarint(entry.length)
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!
    const prev = entries[i - 1]
    if (i > 0 && prev && entry.offset === prev.offset + prev.length)
      pbf.writeVarint(0)
    else
      pbf.writeVarint(entry.offset + 1)
  }
  return pbf.finish().slice()
}

/**
 * The entry that answers `tileId` within one directory, or `undefined`.
 *
 * Binary search for the last entry whose `tileId` is ≤ the target. That entry
 * either covers the target with its run, or is a leaf pointer (whose range
 * extends to the next entry, so it is the only leaf that can hold the
 * target), or the target falls in a gap — an empty tile.
 */
/** Binary-search a `CompactDirectory` for `tileId`. */
export function findTileInCompactDirectory(dir: CompactDirectory, tileId: number): Entry | undefined {
  const { tileIds, offsets, lengths, runLengths } = dir
  let lo = 0
  let hi = dir.count - 1
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1
    const midId = tileIds[mid]!
    if (tileId > midId)
      lo = mid + 1
    else if (tileId < midId)
      hi = mid - 1
    else
      return { tileId: midId, offset: offsets[mid]!, length: lengths[mid]!, runLength: runLengths[mid]! }
  }
  if (hi >= 0) {
    const runLength = runLengths[hi]!
    const entryId = tileIds[hi]!
    if (runLength === 0 || tileId - entryId < runLength)
      return { tileId: entryId, offset: offsets[hi]!, length: lengths[hi]!, runLength }
  }
  return undefined
}

export function findTile(entries: readonly Entry[], tileId: number): Entry | undefined {
  let lo = 0
  let hi = entries.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const cmp = tileId - entries[mid]!.tileId
    if (cmp > 0)
      lo = mid + 1
    else if (cmp < 0)
      hi = mid - 1
    else
      return entries[mid]
  }
  // `hi` is now the last entry with tileId < target.
  if (hi >= 0) {
    const entry = entries[hi]!
    if (entry.runLength === 0)
      return entry
    if (tileId - entry.tileId < entry.runLength)
      return entry
  }
  return undefined
}
