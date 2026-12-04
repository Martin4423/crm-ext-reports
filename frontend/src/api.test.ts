import { beforeEach, describe, expect, it, vi } from 'vitest'
import { queryRecords, type RecordPage } from '@arnoldcss/sdk'
import { allRecords, allReportRows, reportCountForExport, runReport, type ReportSpec } from './api'

vi.mock('@arnoldcss/sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof import('@arnoldcss/sdk')>()
  return { ...sdk, queryRecords: vi.fn() }
})

const queryRecordsMock = vi.mocked(queryRecords)
const summarySpec: ReportSpec = {
  targetEntity: 'Account',
  reportType: 'summary',
  columns: [],
  chartType: 'none',
}

describe('allRecords', () => {
  beforeEach(() => queryRecordsMock.mockReset())

  it('loads all pages instead of silently stopping at the first page', async () => {
    queryRecordsMock
      .mockResolvedValueOnce({
        items: [
          { id: 'report-1', version: 1 },
          { id: 'report-2', version: 1 },
        ],
        total: 3,
        page: 0,
        size: 2,
      } satisfies RecordPage)
      .mockResolvedValueOnce({
        items: [{ id: 'report-3', version: 1 }],
        total: 3,
        page: 1,
        size: 2,
      } satisfies RecordPage)

    const records = await allRecords('ReportDefinition', { sort: [{ field: 'name', dir: 'asc' }] }, 2)

    expect(records.map((record) => record.id)).toEqual(['report-1', 'report-2', 'report-3'])
    expect(queryRecordsMock).toHaveBeenNthCalledWith(1, 'ReportDefinition', {
      sort: [{ field: 'name', dir: 'asc' }],
      page: { size: 2, number: 0 },
    })
    expect(queryRecordsMock).toHaveBeenNthCalledWith(2, 'ReportDefinition', {
      sort: [{ field: 'name', dir: 'asc' }],
      page: { size: 2, number: 1 },
    })
  })
})

describe('report row limits', () => {
  beforeEach(() => queryRecordsMock.mockReset())

  it('uses the server total for ungrouped record counts without loading all rows', async () => {
    queryRecordsMock.mockResolvedValueOnce({
      items: [{ id: 'account-1', version: 1 }],
      total: 1234,
      page: 0,
      size: 1,
    } satisfies RecordPage)

    await expect(runReport(summarySpec)).resolves.toEqual({ total: 1234 })
    expect(queryRecordsMock).toHaveBeenCalledTimes(1)
    expect(queryRecordsMock.mock.calls[0]?.[1].page).toEqual({ size: 1, number: 0 })
  })

  it('marks capped counts as lower bounds and keeps exact counts exact', async () => {
    queryRecordsMock.mockResolvedValueOnce({
      items: [{ id: 'account-1', version: 1 }],
      total: 10_000,
      totalCapped: true,
      page: 0,
      size: 1,
    } satisfies RecordPage)

    await expect(runReport(summarySpec)).resolves.toEqual({ total: 10_000, totalCapped: true })

    queryRecordsMock.mockResolvedValueOnce({
      items: [{ id: 'account-1', version: 1 }],
      total: 10_000,
      totalCapped: false,
      page: 0,
      size: 1,
    } satisfies RecordPage)
    await expect(runReport(summarySpec)).resolves.toEqual({ total: 10_000, totalCapped: false })
  })

  it('does not infer an exact count from a single row when the server omits total', async () => {
    queryRecordsMock.mockResolvedValueOnce({
      items: [{ id: 'account-1', version: 1 }],
      page: 0,
      size: 1,
    } satisfies RecordPage)

    await expect(runReport(summarySpec)).rejects.toThrow('Počet záznamů se nepodařilo určit')
  })

  it('preserves capped totals for paged list reports', async () => {
    queryRecordsMock.mockResolvedValueOnce({
      items: [{ id: 'account-1', version: 1 }],
      total: 10_000,
      totalCapped: true,
      page: 200,
      size: 50,
    } satisfies RecordPage)

    await expect(runReport({ ...summarySpec, reportType: 'list' }, 200)).resolves.toEqual({
      rows: [{ id: 'account-1', version: 1 }],
      total: 10_000,
      totalCapped: true,
    })
  })

  it('keeps exact counts numeric in spreadsheet exports and marks capped counts as text', () => {
    expect(reportCountForExport(1234, false)).toBe(1234)
    expect(reportCountForExport(10_000, true)).toBe('10\u00a0000+')
  })

  it('rejects large ungrouped summaries and exports with a clear filter hint', async () => {
    const largePage = {
      items: [{ id: 'account-1', version: 1 }],
      total: 10_001,
      page: 0,
      size: 200,
    } satisfies RecordPage
    queryRecordsMock.mockResolvedValue(largePage)

    await expect(runReport({ ...summarySpec, sumField: 'annualRevenue' })).rejects.toThrow('Zpřesni filtry')
    await expect(allReportRows({ ...summarySpec, reportType: 'list' })).rejects.toThrow('Zpřesni filtry')
  })
})
