// decodeMvtFlat — an MVT decoder that answers in typed arrays.
//
// This is deliberately a second decoder rather than a reuse of `Pbf` +
// `VectorTile`, for two reasons.
//
// **It has to survive being turned into a string.** WorkerPool ships its
// handlers by stringifying them into an inline worker, so anything a handler
// reaches for through an import is simply not there when it runs. This
// function closes over nothing at all — no imports, no module constants, no
// sibling helpers — which is a property the file is written to preserve, not
// an accident. Adding an import here breaks decoding in the worker while
// leaving every main-thread test passing, so don't.
//
// **It decodes to a different shape.** The output is flat typed arrays whose
// buffers are transferred to the main thread rather than copied. That is the
// entire point of the exercise: a tile decoded into `{x, y}` objects is
// hundreds of thousands of allocations that structured-clone must then walk
// and rebuild, which costs more than the decode it was meant to save. Moving
// work to a worker only helps when what crosses the boundary is cheap.
//
// Geometry stays lazy on the far side. The layout below is the tile's own —
// shared key and value tables, features as indices into them — so the main
// thread materialises a feature's points and properties when something asks
// for them, exactly as the Pbf path does.
//
// `test/mvt-flat.test.ts` decodes the same fixtures both ways and asserts the
// results match, which is what keeps the duplication honest.

export interface FlatLayer {
  name: string
  version: number
  extent: number
  /** Shared property-key table; `tags` indexes into it. */
  keys: string[]
  /** Shared property-value table. */
  values: Array<string | number | boolean | null>
  /** Feature ids; `NaN` where the tile gave none. */
  ids: Float64Array
  /** MVT geometry type per feature: 0 unknown, 1 point, 2 line, 3 polygon. */
  types: Uint8Array
  /** Feature `f` owns `tags[tagStart[f] .. tagStart[f + 1]]`, as key/value pairs. */
  tagStart: Uint32Array
  tags: Uint32Array
  /** Feature `f` owns rings `ringStart[f] .. ringStart[f + 1]`. */
  ringStart: Uint32Array
  /** Ring `r` covers points `ringOffset[r] .. ringOffset[r + 1]`. */
  ringOffset: Uint32Array
  /** Interleaved x, y in tile units. */
  coords: Int32Array
}

export interface FlatTile {
  layers: FlatLayer[]
}

/** Every ArrayBuffer in a decoded tile, for a `postMessage` transfer list. */
export function flatTileBuffers(tile: FlatTile): ArrayBuffer[] {
  const buffers: ArrayBuffer[] = []
  for (const layer of tile.layers) {
    buffers.push(
      layer.ids.buffer as ArrayBuffer,
      layer.types.buffer as ArrayBuffer,
      layer.tagStart.buffer as ArrayBuffer,
      layer.tags.buffer as ArrayBuffer,
      layer.ringStart.buffer as ArrayBuffer,
      layer.ringOffset.buffer as ArrayBuffer,
      layer.coords.buffer as ArrayBuffer,
    )
  }
  return buffers
}

/**
 * Decode a `.pbf` tile into flat arrays.
 *
 * Self-contained by construction — see the note at the top of the file.
 */
export function decodeMvtFlat(bytes: Uint8Array): FlatTile {
  const buf = bytes
  const len = buf.length
  let dataView: DataView | null = null
  let pos = 0

  const g = globalThis as { __tsMapsUtf8Decoder?: TextDecoder }
  let textDecoder = g.__tsMapsUtf8Decoder ?? null
  if (!textDecoder && typeof TextDecoder !== 'undefined') {
    textDecoder = new TextDecoder('utf-8')
    g.__tsMapsUtf8Decoder = textDecoder
  }

  function readVarint(isSigned?: boolean, limit = len): number {
    if (pos >= limit)
      return 0
    let byte = buf[pos++]
    let value = byte & 0x7F
    if (byte < 0x80 || pos >= limit)
      return value
    byte = buf[pos++]
    value |= (byte & 0x7F) << 7
    if (byte < 0x80 || pos >= limit)
      return value
    byte = buf[pos++]
    value |= (byte & 0x7F) << 14
    if (byte < 0x80 || pos >= limit)
      return value
    byte = buf[pos++]
    value |= (byte & 0x7F) << 21
    if (byte < 0x80 || pos >= limit)
      return value

    let high = 0
    byte = buf[pos++]
    value |= (byte & 0x0F) << 28
    high = (byte & 0x70) >> 4
    if (byte < 0x80 || pos >= limit)
      return toNum(value, high, isSigned === true)

    if (pos >= limit)
      return toNum(value, high, isSigned === true)
    byte = buf[pos++]
    high |= (byte & 0x7F) << 3
    if (byte < 0x80 || pos >= limit)
      return toNum(value, high, isSigned === true)
    byte = buf[pos++]
    high |= (byte & 0x7F) << 10
    if (byte < 0x80 || pos >= limit)
      return toNum(value, high, isSigned === true)
    byte = buf[pos++]
    high |= (byte & 0x7F) << 17
    if (byte < 0x80 || pos >= limit)
      return toNum(value, high, isSigned === true)
    byte = buf[pos++]
    high |= (byte & 0x7F) << 24
    if (byte < 0x80 || pos >= limit)
      return toNum(value, high, isSigned === true)

    byte = buf[pos++]
    high |= (byte & 0x01) << 31
    if (byte < 0x80)
      return toNum(value, high, isSigned === true)

    throw new Error('Expected varint not more than 10 bytes')
  }

  function toNum(low: number, high: number, isSigned: boolean): number {
    const SHIFT_LEFT_32 = (1 << 16) * (1 << 16)
    if (isSigned && (high & 0x80000000) !== 0) {
      const negLow = (~low + 1) >>> 0
      let negHigh = (~high) >>> 0
      if (negLow === 0)
        negHigh = (negHigh + 1) >>> 0
      return -(negHigh * SHIFT_LEFT_32 + negLow)
    }
    return (high >>> 0) * SHIFT_LEFT_32 + (low >>> 0)
  }

  function readSVarint(): number {
    const n = readVarint()
    return n % 2 === 1 ? (n + 1) / -2 : n / 2
  }

  function readString(end: number): string {
    const clampedEnd = Math.min(end, len)
    const start = pos
    const byteLen = clampedEnd - start
    pos = clampedEnd
    if (byteLen <= 0)
      return ''
    // Fast ASCII path avoids `subarray` + TextDecoder boundary overhead on
    // short property keys and road/class strings (the vast majority of MVT strings).
    if (byteLen <= 48) {
      let ascii = true
      let out = ''
      for (let i = start; i < clampedEnd; i++) {
        const b = buf[i]!
        if (b >= 0x80) {
          ascii = false
          break
        }
        out += String.fromCharCode(b)
      }
      if (ascii)
        return out
    }
    const slice = buf.subarray(start, clampedEnd)
    if (textDecoder)
      return textDecoder.decode(slice)
    let out = ''
    for (let i = 0; i < slice.length; i++)
      out += String.fromCharCode(slice[i])
    return out
  }

  function readDouble(): number {
    if (pos + 8 > len) {
      pos = len
      return 0
    }
    if (dataView === null)
      dataView = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    const v = dataView.getFloat64(pos, true)
    pos += 8
    return v
  }

  function readFloat(): number {
    if (pos + 4 > len) {
      pos = len
      return 0
    }
    if (dataView === null)
      dataView = new DataView(buf.buffer, buf.byteOffset, buf.byteLength)
    const v = dataView.getFloat32(pos, true)
    pos += 4
    return v
  }

  /** Step over a field whose contents we don't need. */
  function skip(wireType: number): void {
    if (wireType === 0) {
      while (pos < len && buf[pos++] >= 0x80) { /* varint continuation */ }
    }
    else if (wireType === 2) {
      pos = Math.min(readVarint() + pos, len)
    }
    else if (wireType === 5) {
      pos = Math.min(pos + 4, len)
    }
    else if (wireType === 1) {
      pos = Math.min(pos + 8, len)
    }
    else {
      throw new Error(`Unimplemented wire type: ${wireType}`)
    }
  }

  function readValue(parentLimit = len): string | number | boolean | null {
    const end = Math.min(readVarint(false, parentLimit) + pos, parentLimit, len)
    let value: string | number | boolean | null = null
    while (pos < end && pos < len) {
      const key = readVarint(false, end)
      const tag = key >>> 3
      const wire = key & 0x7
      if (tag === 1) {
        value = readString(Math.min(readVarint(false, end) + pos, end))
      }
      else if (tag === 2) {
        value = readFloat()
      }
      else if (tag === 3) {
        value = readDouble()
      }
      else if (tag === 4) {
        value = readVarint(true, end)
      }
      else if (tag === 5) {
        value = readVarint(false, end)
      }
      else if (tag === 6) {
        const n = readVarint(false, end)
        value = n % 2 === 1 ? (n + 1) / -2 : n / 2
      }
      else if (tag === 7) {
        value = readVarint(false, end) !== 0
      }
      else {
        skip(wire)
      }
    }
    pos = end
    return value
  }

  const layers: FlatLayer[] = []

  while (pos < len) {
    const key = readVarint()
    const tag = key >> 3
    const wire = key & 0x7

    if (tag !== 3) {
      skip(wire)
      continue
    }

    const layerEnd = Math.min(readVarint() + pos, len)
    let name = ''
    let version = 1
    let extent = 4096
    const keys: string[] = []
    const values: Array<string | number | boolean | null> = []
    // Feature bodies are scanned in a second pass so the shared tables are
    // complete first; a tile is free to emit them after the features.
    const featureRanges: number[] = []

    while (pos < layerEnd && pos < len) {
      const fkey = readVarint()
      const ftag = fkey >> 3
      const fwire = fkey & 0x7

      if (ftag === 15) {
        version = readVarint()
      }
      else if (ftag === 1) {
        name = readString(readVarint() + pos)
      }
      else if (ftag === 5) {
        extent = readVarint()
      }
      else if (ftag === 3) {
        keys.push(readString(readVarint() + pos))
      }
      else if (ftag === 4) {
        values.push(readValue(layerEnd))
      }
      else if (ftag === 2) {
        const featureEnd = Math.min(readVarint() + pos, layerEnd, len)
        featureRanges.push(pos, featureEnd)
        pos = featureEnd
      }
      else {
        skip(fwire)
      }
    }

    const count = featureRanges.length / 2
    const ids = new Float64Array(count)
    const types = new Uint8Array(count)
    const tagStart = new Uint32Array(count + 1)
    const ringStart = new Uint32Array(count + 1)

    // Growable typed arrays avoid intermediate JS `number[]` boxing (8 B/elem)
    // plus a second full copy into typed arrays at the end of every layer.
    let tagsBuf = new Uint32Array(Math.max(16, count * 4))
    let tagsLen = 0
    let ringBuf = new Uint32Array(Math.max(16, count + 1))
    ringBuf[0] = 0
    let ringLen = 1
    let coordsBuf = new Int32Array(Math.max(32, count * 8))
    let coordsLen = 0

    for (let f = 0; f < count; f++) {
      const start = featureRanges[f * 2]
      const end = featureRanges[f * 2 + 1]
      pos = start

      ids[f] = Number.NaN
      tagStart[f] = tagsLen
      ringStart[f] = ringLen - 1

      let geometryStart = -1
      let geometryEnd = -1

      while (pos < end && pos < len) {
        const gkey = readVarint()
        const gtag = gkey >> 3
        const gwire = gkey & 0x7

        if (gtag === 1) {
          ids[f] = readVarint()
        }
        else if (gtag === 2) {
          if (gwire === 2) {
            const tagsEnd = Math.min(readVarint() + pos, end, len)
            // Uncaptured local `tpos` keeps cursor in a CPU register instead of
            // a closure-captured heap cell inside the packed-tags inner loop.
            let tpos = pos
            while (tpos < tagsEnd) {
              if (tagsLen >= tagsBuf.length) {
                const next = new Uint32Array(tagsBuf.length * 2)
                next.set(tagsBuf)
                tagsBuf = next
              }
              let b = buf[tpos++]!
              if (b < 0x80) {
                tagsBuf[tagsLen++] = b
              }
              else {
                let v = b & 0x7F
                if (tpos < tagsEnd) {
                  b = buf[tpos++]!
                  v |= (b & 0x7F) << 7
                  if (b < 0x80) {
                    tagsBuf[tagsLen++] = v
                    continue
                  }
                  pos = tpos - 2
                  tagsBuf[tagsLen++] = readVarint(false, tagsEnd)
                  tpos = pos
                }
                else {
                  tagsBuf[tagsLen++] = v
                }
              }
            }
            pos = tpos
          }
          else {
            if (tagsLen >= tagsBuf.length) {
              const next = new Uint32Array(tagsBuf.length * 2)
              next.set(tagsBuf)
              tagsBuf = next
            }
            tagsBuf[tagsLen++] = readVarint()
          }
        }
        else if (gtag === 3) {
          types[f] = readVarint()
        }
        else if (gtag === 4) {
          geometryEnd = Math.min(readVarint() + pos, end, len)
          geometryStart = pos
          pos = geometryEnd
        }
        else {
          skip(gwire)
        }
      }

      if (geometryStart < 0)
        continue

      // Uncaptured local `gpos` stays in a CPU register across the entire
      // geometry stream instead of going through the closure LexicalEnvironment.
      let gpos = geometryStart
      let cmd = 1
      let length = 0
      let x = 0
      let y = 0
      let ringPoints = 0
      let ringFirstX = 0
      let ringFirstY = 0
      let inRing = false

      while (gpos < geometryEnd) {
        if (length <= 0) {
          const b0 = buf[gpos++]!
          let cmdLen = b0 & 0x7F
          if (b0 >= 0x80) {
            pos = gpos - 1
            cmdLen = readVarint(false, geometryEnd)
            gpos = pos
          }
          cmd = cmdLen & 0x7
          length = cmdLen >>> 3
          if (cmd === 7 && length !== 1)
            throw new Error(`Invalid MVT ClosePath count: ${length}`)
          if (length === 0)
            continue
        }
        length--

        if (cmd === 1 || cmd === 2) {
          if (gpos >= geometryEnd) {
            length++
            break
          }
          let b = buf[gpos++]!
          let zx = b & 0x7F
          if (b >= 0x80 && gpos < geometryEnd) {
            b = buf[gpos++]!
            zx |= (b & 0x7F) << 7
            if (b >= 0x80) {
              pos = gpos - 2
              zx = readVarint(false, geometryEnd)
              gpos = pos
            }
          }
          if (gpos >= geometryEnd) {
            length++
            break
          }
          b = buf[gpos++]!
          let zy = b & 0x7F
          if (b >= 0x80 && gpos < geometryEnd) {
            b = buf[gpos++]!
            zy |= (b & 0x7F) << 7
            if (b >= 0x80) {
              pos = gpos - 2
              zy = readVarint(false, geometryEnd)
              gpos = pos
            }
          }
          x += (zx >>> 1) ^ (-(zx & 1))
          y += (zy >>> 1) ^ (-(zy & 1))

          if (cmd === 1) {
            if (inRing) {
              if (ringLen >= ringBuf.length) {
                const next = new Uint32Array(ringBuf.length * 2)
                next.set(ringBuf)
                ringBuf = next
              }
              ringBuf[ringLen++] = coordsLen >> 1
            }
            inRing = true
            ringPoints = 0
          }
          if (!inRing) {
            inRing = true
            ringPoints = 0
          }
          if (ringPoints === 0) {
            ringFirstX = x
            ringFirstY = y
          }
          if (coordsLen + 2 > coordsBuf.length) {
            const next = new Int32Array(coordsBuf.length * 2)
            next.set(coordsBuf)
            coordsBuf = next
          }
          coordsBuf[coordsLen++] = x
          coordsBuf[coordsLen++] = y
          ringPoints++
        }
        else if (cmd === 7) {
          if (inRing && ringPoints > 0) {
            if (coordsLen + 2 > coordsBuf.length) {
              const next = new Int32Array(coordsBuf.length * 2)
              next.set(coordsBuf)
              coordsBuf = next
            }
            coordsBuf[coordsLen++] = ringFirstX
            coordsBuf[coordsLen++] = ringFirstY
            ringPoints++
          }
        }
        else {
          throw new Error(`Unknown geometry command id: ${cmd}`)
        }
      }
      pos = gpos

      if (inRing) {
        if (ringLen >= ringBuf.length) {
          const next = new Uint32Array(ringBuf.length * 2)
          next.set(ringBuf)
          ringBuf = next
        }
        ringBuf[ringLen++] = coordsLen >> 1
      }

      if (length > 0)
        throw new Error(`Truncated geometry: ${length} coordinate pair(s) missing`)
    }

    tagStart[count] = tagsLen
    ringStart[count] = ringLen - 1
    pos = layerEnd

    if (name.length === 0)
      continue

    // Trim oversized slack (> 4 KiB) before transferring buffers across threads.
    const tags = tagsBuf.length - tagsLen > 1024 ? tagsBuf.slice(0, tagsLen) : tagsBuf.subarray(0, tagsLen)
    const ringOffset = ringBuf.length - ringLen > 1024 ? ringBuf.slice(0, ringLen) : ringBuf.subarray(0, ringLen)
    const coords = coordsBuf.length - coordsLen > 1024 ? coordsBuf.slice(0, coordsLen) : coordsBuf.subarray(0, coordsLen)

    layers.push({
      name,
      version,
      extent,
      keys,
      values,
      ids,
      types,
      tagStart,
      tags,
      ringStart,
      ringOffset,
      coords,
    })
  }

  return { layers }
}
