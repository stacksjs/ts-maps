// The address verifier contract: what any `AddressVerificationProvider` must do.

import type { ContractCase, ContractRunner } from './contract'
import type { AddressVerificationProvider, StructuredAddressInput, VerifiedAddress } from '../core-map/services/providers/AddressVerifier'
import { check, expectAbort, expectFailure, register } from './contract'

const CONFIDENCES = new Set(['rooftop', 'interpolated', 'street'])

/** Check a verified address: its fields, valid coordinates, a source and a known confidence. */
export function checkVerifiedAddress(address: VerifiedAddress, where: string = 'verified address'): void {
  check(address && typeof address === 'object', 'verify.shape', `${where} is not an object`)
  for (const key of ['line', 'city', 'postalCode'] as const)
    check(typeof address[key] === 'string', 'verify.shape', `${where} ${key} is not a string`)
  check(Number.isFinite(address.latitude) && Math.abs(address.latitude) <= 90 && Number.isFinite(address.longitude) && Math.abs(address.longitude) <= 180, 'verify.coordinates', `${where} has invalid coordinates ${address.latitude},${address.longitude}`)
  check(!(address.latitude === 0 && address.longitude === 0), 'verify.coordinates', `${where} is at 0,0`)
  check(typeof address.source === 'string' && address.source.length > 0, 'verify.source', `${where} has no source`)
  check(CONFIDENCES.has(address.confidence), 'verify.confidence', `${where} has confidence "${address.confidence}"; want rooftop, interpolated or street`)
  if (address.country !== undefined)
    check(typeof address.country === 'string', 'verify.shape', `${where} country is not a string`)
}

export interface AddressVerifierContractFixtures {
  /** An address the backend verifies. */
  match: StructuredAddressInput
  /** An address it has no match for. */
  noMatch?: StructuredAddressInput
  /** Checks the verified `match` must also pass, e.g. a minimum confidence. */
  expect?: (address: VerifiedAddress) => boolean
  /** Makes the same verifier wired to a backend that fails: `verify` must reject, so a chain can fall through. */
  failing?: () => AddressVerificationProvider
}

/** The cases of the address verifier contract. */
export function addressVerifierCases(make: () => AddressVerificationProvider, fixtures: AddressVerifierContractFixtures): ContractCase[] {
  const cases: ContractCase[] = []
  const add = (rule: string, name: string, run: () => Promise<void>): void => {
    cases.push({ rule, name, run })
  }
  add('verifier.shape', 'has a name and verify', async () => {
    const v = make()
    check(typeof v.name === 'string' && v.name.length > 0, 'verifier.shape', 'verifier has no name')
    check(typeof v.verify === 'function', 'verifier.shape', 'verifier has no verify')
  })
  add('verify.match', 'verifies the fixture address', async () => {
    const address = await make().verify(fixtures.match)
    check(address !== null && address !== undefined, 'verify.match', `verify(${JSON.stringify(fixtures.match)}) gave null`)
    checkVerifiedAddress(address!, 'verify(match)')
    if (fixtures.expect)
      check(fixtures.expect(address!), 'verify.match', `verify(match) gave ${JSON.stringify(address)}, which the fixture's expect rejects`)
  })
  if (fixtures.noMatch) {
    const noMatch = fixtures.noMatch
    add('verify.no-match', 'answers an unknown address with null', async () => {
      const address = await make().verify(noMatch)
      check(address === null, 'verify.no-match', `verify(${JSON.stringify(noMatch)}) gave ${JSON.stringify(address)}; want null`)
    })
  }
  add('verify.abort', 'rejects with an AbortError when aborted', async () => {
    const pre = new AbortController()
    pre.abort()
    await expectAbort(make().verify(fixtures.match, { signal: pre.signal }), 'verify.abort', 'verify with an aborted signal')
  })
  if (fixtures.failing) {
    const failing = fixtures.failing
    add('verify.error', 'rejects when the backend fails', async () => {
      await expectFailure(failing().verify(fixtures.match), 'verify.error', 'verify against a failing backend')
    })
  }
  return cases
}

/** Register the address verifier contract with a test runner: `bun:test` (or the runner's globals) by default. */
export function addressVerifierContract(make: () => AddressVerificationProvider, fixtures: AddressVerifierContractFixtures, runner?: Partial<ContractRunner>): void {
  register(`address verifier contract: ${make().name}`, addressVerifierCases(make, fixtures), runner)
}
