// `transformRequest`: one hook for every request a map makes for its
// resources, as Mapbox GL and MapLibre have it. It can add headers (a key, a
// bearer token), set credentials, or rewrite the URL (a signature, a proxy).
//
// Caches key on the URL as it was before the hook: a rotated key or a fresh
// signature must not make cached and downloaded tiles look new.

/** What is being requested. */
export type ResourceType = 'Tile' | 'Glyphs' | 'SpriteImage' | 'SpriteJSON' | 'Source' | 'Style' | 'Image'

/** How to make a request: the URL to ask, and headers and credentials to ask with. */
export interface RequestParameters {
  url: string
  headers?: Record<string, string>
  credentials?: RequestCredentials
}

/** Return parameters to change a request, or nothing to leave it alone. */
// eslint-disable-next-line no-unused-vars
export type RequestTransformFunction = (url: string, resourceType: ResourceType) => RequestParameters | void | undefined

/** The hook's answer for a request, or undefined when there is no hook or it leaves the request alone. */
export function transformRequestFor(transform: RequestTransformFunction | null | undefined, url: string, resourceType: ResourceType): RequestParameters | undefined {
  if (!transform)
    return undefined
  const params = transform(url, resourceType)
  if (!params || typeof params !== 'object')
    return undefined
  return { ...params, url: typeof params.url === 'string' && params.url ? params.url : url }
}

/** `init` with the parameters' headers and credentials merged in. */
export function requestInitFor(params: RequestParameters | undefined, init: RequestInit = {}): RequestInit {
  if (!params)
    return init
  const out: RequestInit = { ...init }
  if (params.headers) {
    const headers = new Headers(init.headers)
    for (const [key, value] of Object.entries(params.headers))
      headers.set(key, value)
    out.headers = headers
  }
  if (params.credentials)
    out.credentials = params.credentials
  return out
}

/** Whether the request needs more than a URL: an `<img>` cannot send headers or choose credentials. */
export function needsFetch(params: RequestParameters | undefined): boolean {
  return !!params && (!!params.headers && Object.keys(params.headers).length > 0 || !!params.credentials)
}

/**
 * A fetch that sends each request through the hook `current()` returns at
 * the time of the request, so a hook set later applies from then on.
 * `base(url, init, requestUrl)` is asked with the URL before the hook, for
 * cache keys, and the URL to request.
 */
export function transformingFetch(
  current: () => RequestTransformFunction | null | undefined,
  resourceType: ResourceType,
  // eslint-disable-next-line no-unused-vars
  base: (url: string, init?: RequestInit, requestUrl?: string) => Promise<Response>,
): (url: string, init?: RequestInit) => Promise<Response> {
  return (url, init) => {
    const params = transformRequestFor(current(), url, resourceType)
    return params ? base(url, requestInitFor(params, init), params.url) : base(url, init)
  }
}

/**
 * Headers to add to requests by URL prefix, the serialisable form of a
 * hook for bindings where a function cannot go (React Native's WebView, stx's
 * server-rendered props): `{ 'https://tiles.mapshq.org/': { 'X-MapsHQ-Key': key } }`.
 * Scoped by prefix so a key never reaches another host.
 */
export type RequestHeaders = Record<string, Record<string, string>>

/** The headers `requestHeaders` gives a URL: every matching prefix's, longest last. */
export function headersFor(requestHeaders: RequestHeaders | null | undefined, url: string): Record<string, string> | undefined {
  if (!requestHeaders)
    return undefined
  let out: Record<string, string> | undefined
  const prefixes = Object.keys(requestHeaders).filter(prefix => prefix && url.startsWith(prefix)).sort((a, b) => a.length - b.length)
  for (const prefix of prefixes)
    out = { ...out, ...requestHeaders[prefix] }
  return out
}

/**
 * One hook from a `transformRequest` and `requestHeaders`: the hook's answer,
 * with the matching headers under its own. Undefined when there is neither.
 */
export function composeTransform(transform: RequestTransformFunction | null | undefined, requestHeaders: RequestHeaders | null | undefined): RequestTransformFunction | undefined {
  const hasHeaders = !!requestHeaders && Object.keys(requestHeaders).length > 0
  if (!hasHeaders)
    return transform ?? undefined
  return (url, resourceType) => {
    const params = transformRequestFor(transform, url, resourceType)
    const headers = headersFor(requestHeaders, params?.url ?? url)
    if (!headers)
      return params
    return { ...params, url: params?.url ?? url, headers: { ...headers, ...params?.headers } }
  }
}

/**
 * The style `metadata` key a style can carry request headers under, by URL
 * prefix, for the hosts it names: how `styles.mapshq({ key })` sends its key
 * as a header. Applied while the style is set, under the map's own.
 */
export const STYLE_REQUEST_HEADERS = 'ts-maps:request-headers'

/** The request headers a style carries in its metadata, if any. */
export function styleRequestHeaders(style: { metadata?: Record<string, unknown> } | null | undefined): RequestHeaders | undefined {
  const value = style?.metadata?.[STYLE_REQUEST_HEADERS]
  return value && typeof value === 'object' ? value as RequestHeaders : undefined
}

/** Two sets of headers by prefix, `over`'s winning where both name a prefix's header. */
export function mergeRequestHeaders(under: RequestHeaders | null | undefined, over: RequestHeaders | null | undefined): RequestHeaders | undefined {
  if (!under)
    return over ?? undefined
  if (!over)
    return under
  const out: RequestHeaders = { ...under }
  for (const [prefix, headers] of Object.entries(over))
    out[prefix] = { ...out[prefix], ...headers }
  return out
}
