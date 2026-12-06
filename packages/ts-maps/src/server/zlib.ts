// A `Decompressor` backed by `node:zlib`, which Bun implements natively. Unlike
// the browser-safe default (gzip only, via DecompressionStream) it covers every
// codec the PMTiles spec names: gzip, brotli and — where the runtime has it —
// zstd. Synchronous on purpose: a tile is tens to hundreds of KB and inflates
// in well under a millisecond, cheaper than a round trip through a stream.

import type { Decompressor } from '../core-map/pmtiles/compression'
import * as zlib from 'node:zlib'
import { compressionName } from '../core-map/pmtiles/compression'
import { Compression } from '../core-map/pmtiles/header'

/** Upper bound on inflated tile/directory size to guard against zip-bomb OOMs. */
const MAX_OUTPUT_LENGTH = 16 * 1024 * 1024

/** Compressed payloads larger than this inflate off the main thread. */
const ASYNC_THRESHOLD_BYTES = 64 * 1024

// eslint-disable-next-line no-unused-vars
type SyncCodec = (bytes: Uint8Array, options?: { maxOutputLength?: number }) => Uint8Array

// `zstdDecompressSync` is recent (Node 22.15 / Bun 1.2); reach for it by name
// so older type definitions and runtimes degrade to a clear error.
const zstdDecompressSync = (zlib as unknown as { zstdDecompressSync?: SyncCodec }).zstdDecompressSync

function gunzipAsync(bytes: Uint8Array): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    zlib.gunzip(bytes, { maxOutputLength: MAX_OUTPUT_LENGTH }, (err, out) => {
      if (err)
        reject(err)
      else
        resolve(out)
    })
  })
}

function brotliAsync(bytes: Uint8Array): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    zlib.brotliDecompress(bytes, { maxOutputLength: MAX_OUTPUT_LENGTH }, (err, out) => {
      if (err)
        reject(err)
      else
        resolve(out)
    })
  })
}

export const nodeDecompress: Decompressor = (bytes, compression) => {
  switch (compression) {
    case Compression.None:
    case Compression.Unknown:
      return bytes
    case Compression.Gzip:
      if (bytes.byteLength > ASYNC_THRESHOLD_BYTES)
        return gunzipAsync(bytes)
      return zlib.gunzipSync(bytes, { maxOutputLength: MAX_OUTPUT_LENGTH })
    case Compression.Brotli:
      if (bytes.byteLength > ASYNC_THRESHOLD_BYTES)
        return brotliAsync(bytes)
      return zlib.brotliDecompressSync(bytes, { maxOutputLength: MAX_OUTPUT_LENGTH })
    case Compression.Zstd:
      if (zstdDecompressSync)
        return zstdDecompressSync(bytes, { maxOutputLength: MAX_OUTPUT_LENGTH })
      break
  }
  throw new Error(`PMTiles: this runtime cannot decompress ${compressionName(compression)}`)
}
