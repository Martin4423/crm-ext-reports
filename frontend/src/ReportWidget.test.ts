import { describe, expect, it } from 'vitest'
import { reportSpec } from './reportSpec'
import type { ReportDefinition } from './api'

const report = (filtersJson: string): ReportDefinition => ({
  id: 'report-1',
  version: 1,
  name: 'Test report',
  targetEntity: 'Account',
  reportType: 'summary',
  filtersJson,
  chartType: 'pie',
  groupBy: 'industry',
})

describe('reportSpec', () => {
  it('omits empty AND/OR filters so an unfiltered report includes records', () => {
    expect(reportSpec(report(JSON.stringify({ operator: 'or', filters: [] }))).filter).toBeUndefined()
    expect(reportSpec(report(JSON.stringify({ operator: 'and', filters: [] }))).filter).toBeUndefined()
  })

  it('keeps the selected operator when filters exist', () => {
    const filter = { field: 'industry', op: 'eq', value: 'technology' }
    expect(reportSpec(report(JSON.stringify({ operator: 'or', filters: [filter] }))).filter).toEqual({ or: [filter] })
    expect(reportSpec(report(JSON.stringify({ operator: 'and', filters: [filter] }))).filter).toEqual({ and: [filter] })
  })
})
