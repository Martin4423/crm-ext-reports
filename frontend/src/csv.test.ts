import { describe, expect, it } from 'vitest'
import { csvCell } from './csv'

describe('csvCell', () => {
  it.each(['=1+1', '+SUM(A1:A2)', '-1+2', '@SUM(A1)', '  =1+1'])('neutralizes spreadsheet formulas: %s', (value) => {
    expect(csvCell(value)).toBe(`"'${value.replaceAll('"', '""')}"`)
  })

  it('quotes values and escapes embedded quotes', () => {
    expect(csvCell('A "quoted" value')).toBe('"A ""quoted"" value"')
    expect(csvCell(-12)).toBe('"-12"')
    expect(csvCell('-12')).toBe('"\'-12"')
  })
})
