// ts-maps/testing — conformance suites for geocoder providers, servers that
// speak the Gazetteer wire contract, and address verifiers. Runner-agnostic:
// each suite registers with `bun:test` (or the runner's globals) by default,
// or with the `{ describe, it }` given. Pulls in no renderer.
//
//   import { geocoderProviderContract } from 'ts-maps/testing'
//   geocoderProviderContract(() => new MyGeocoder(), { query: 'Portland' })

export {
  addressVerifierCases,
  addressVerifierContract,
  checkVerifiedAddress,
} from './address'
export type { AddressVerifierContractFixtures } from './address'
export {
  check,
  ContractError,
  expectAbort,
  expectFailure,
  isAbortError,
  mockFetch,
  register,
  resolveRunner,
  runCases,
} from './contract'
export type { ContractCase, ContractReport, ContractRunner, MockFetch, RecordedRequest } from './contract'
export {
  checkGeocodingResult,
  checkGeocodingResults,
  checkGeocodingSuggestion,
  geocoderProviderCases,
  geocoderProviderContract,
  resultCountry,
} from './geocoder'
export type { GeocoderContractFixtures } from './geocoder'
export { geocoderServerCases, geocoderServerContract } from './server'
export type { GeocoderServerContractOptions } from './server'
