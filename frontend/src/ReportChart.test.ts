import { currentLocale, type FieldDef } from '@arnoldcss/sdk'
import { describe, expect, it } from 'vitest'
import { bucketLabel, bucketPoints, fieldValueText, optionKeyFromLabel, translatedOptionValue } from './ReportChart'

const industry = {
  name: 'industry',
  type: 'select',
  label: { cs: 'Odvětví', en: 'Industry' },
  required: false,
  readOnly: false,
  audited: false,
  indexed: false,
  custom: false,
  system: false,
  hidden: false,
  options: ['technology'],
  optionLabels: { technology: { cs: 'Technologie', en: 'Technology' } },
} satisfies FieldDef

describe('report option labels', () => {
  it('uses the localized option label for grouped results and charts', () => {
    const bucket = { key: 'technology', name: null, count: 3 }
    const expected = currentLocale() === 'cs' ? 'Technologie' : 'Technology'

    expect(bucketLabel(bucket, industry)).toBe(expected)
    expect(bucketPoints([bucket], false, industry)[0]?.label).toBe(expected)
  })

  it('translates selected values and preserves unknown option keys', () => {
    expect(translatedOptionValue('technology', industry)).toBe(currentLocale() === 'cs' ? 'Technologie' : 'Technology')
    expect(translatedOptionValue('legacyValue', industry)).toBe('legacyValue')
  })

  it('converts translated filter input back to the stored option key', () => {
    expect(optionKeyFromLabel('Technologie', industry)).toBe('technology')
    expect(optionKeyFromLabel('technology', industry)).toBe('technology')
    expect(optionKeyFromLabel('Legacy value', industry)).toBe('Legacy value')
  })

  it('formats structured names and contact arrays like CRM list cells', () => {
    const fullName = { ...industry, name: 'name', type: 'fullName', options: undefined } satisfies FieldDef
    const email = { ...industry, name: 'email', type: 'email', options: undefined } satisfies FieldDef

    expect(fieldValueText({ first: 'TEST - Jana', last: 'Dvořáková' }, fullName)).toBe('TEST - Jana Dvořáková')
    expect(
      fieldValueText(
        [
          { value: 'alt@test.example', primary: false },
          { value: 'jana@test.example', primary: true },
        ],
        email,
      ),
    ).toBe('jana@test.example')
  })
})
