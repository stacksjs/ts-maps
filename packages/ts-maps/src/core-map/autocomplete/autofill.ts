// Writing a chosen address into a form's own fields: street line, city,
// region, postcode and country, in the order the country writes them.

import type { GeocodingResult } from '../services/types'

/** The parts of an address a checkout or shipping form asks for. */
export interface AddressFields {
  line1: string
  line2: string
  city: string
  region: string
  postalCode: string
  /** ISO 3166-1 alpha-2, upper case, where the result says. */
  country: string
}

export type AddressField = keyof AddressFields

/** The form fields to fill: an element, or a selector for one. */
export type AutofillMapping = Partial<Record<AddressField, HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | string>>

/** The `autocomplete` token each field gets, so browsers and password managers know it. */
export const AUTOFILL_TOKENS: Record<AddressField, string> = {
  line1: 'address-line1',
  line2: 'address-line2',
  city: 'address-level2',
  region: 'address-level1',
  postalCode: 'postal-code',
  country: 'country',
}

/** Countries that write the house number before the street: "1600 Pennsylvania Ave". The rest write it after: "Hauptstraße 12". */
const NUMBER_FIRST = new Set(['US', 'CA', 'GB', 'IE', 'AU', 'NZ', 'FR', 'LU', 'IN', 'ZA', 'PH', 'SG', 'MY', 'TH', 'IL', 'SA', 'AE', 'HK', 'JP', 'KR', 'CN', 'TW'])

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : ''
}

/** A result's address as form fields, from the property names geocoders use. */
export function addressFields(result: GeocodingResult): AddressFields {
  const p = (result.properties ?? {}) as Record<string, unknown>
  const country = (text(p.country_code) || text(p.countrycode) || text(p.countryCode) || (/^[a-z]{2}$/i.test(text(p.country)) ? text(p.country) : '')).toUpperCase()
  const number = text(p.housenumber) || text(p.house_number)
  const street = text(p.street) || text(p.road)
  const line1 = street
    ? number
      ? NUMBER_FIRST.has(country) ? `${number} ${street}` : `${street} ${number}`
      : street
    : text(p.name) || result.text.split(',')[0]!.trim()
  const unit = text(p.unit)
  return {
    line1,
    line2: unit,
    city: text(p.city) || text(p.town) || text(p.village) || text(p.municipality) || text(p.locality),
    region: text(p.state) || text(p.region) || text(p.province),
    postalCode: text(p.postcode) || text(p.postalCode) || text(p.postal_code),
    country,
  }
}

function resolve(target: AutofillMapping[AddressField], root: ParentNode): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null {
  if (!target)
    return null
  return typeof target === 'string' ? root.querySelector(target) : target
}

/** Give each mapped field its `autocomplete` token. */
export function markAutofillFields(mapping: AutofillMapping, root: ParentNode = document): void {
  for (const [field, target] of Object.entries(mapping) as Array<[AddressField, AutofillMapping[AddressField]]>) {
    const el = resolve(target, root)
    if (el && !el.getAttribute('autocomplete'))
      el.setAttribute('autocomplete', AUTOFILL_TOKENS[field])
  }
}

/**
 * Write a result's address into the mapped fields, firing `input` and
 * `change` on each so frameworks that watch them hear it. A field the
 * result has nothing for is emptied, so no part of an old address stays.
 */
export function fillAddress(result: GeocodingResult, mapping: AutofillMapping, root: ParentNode = document): AddressFields {
  const fields = addressFields(result)
  for (const [field, target] of Object.entries(mapping) as Array<[AddressField, AutofillMapping[AddressField]]>) {
    const el = resolve(target, root)
    if (!el)
      continue
    el.value = fields[field]
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }
  return fields
}
