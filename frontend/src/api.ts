import { api, queryRecords, type DataRecord, type FilterNode, type QueryRequest, type RecordPage } from '@arnoldcss/sdk'

/** Public frontend identifier for the standalone Reports extension. */
export const EXTENSION = 'reports'
export const REPORT_ENTITY = 'ReportDefinition'

export type ChartType = 'none' | 'pie' | 'bar' | 'line'
export type ReportDefinition = DataRecord & {
  name: string
  targetEntity: string
  reportType: 'list' | 'summary'
  columnsJson?: string | null
  filtersJson?: string | null
  groupBy?: string | null
  sumField?: string | null
  chartType?: ChartType | null
  trendDateField?: string | null
}
export type ReportFilter = { field: string; op: string; value?: unknown }
export type ReportBucket = { key: unknown; name?: string | null; count: number; sum?: string | number | null }
export type ReportSpec = {
  targetEntity: string
  reportType: 'list' | 'summary'
  columns: string[]
  filter?: FilterNode
  groupBy?: string
  sumField?: string
  chartType: ChartType
  trendDateField?: string
}
export type TrendPoint = { label: string; value: number }
export type ReportRunResult = { rows?: DataRecord[]; total?: number; buckets?: ReportBucket[]; trend?: TrendPoint[] }
export type PageProgress = { loaded: number; total?: number }

export function listReports() {
  return queryRecords(REPORT_ENTITY, { sort: [{ field: 'name', dir: 'asc' }], page: { size: 100, number: 0 } })
}

export function saveReport(id: string | undefined, version: number | undefined, values: Record<string, unknown>) {
  return id && version !== undefined
    ? api.patch<ReportDefinition>(`/api/v1/records/${REPORT_ENTITY}/${id}`, values, {
        'If-Match': `"${version}"`,
      })
    : api.post<ReportDefinition>(`/api/v1/records/${REPORT_ENTITY}`, values)
}

export function removeReport(id: string) {
  return api.delete(`/api/v1/records/${REPORT_ENTITY}/${id}`)
}

export function getReportRows(entity: string, filter: FilterNode | undefined, page: number, size = 50) {
  const query: QueryRequest = { filter, page: { size, number: page } }
  return queryRecords(entity, query)
}

export function getReportBuckets(entity: string, filter: FilterNode | undefined, groupBy: string, sum?: string) {
  return api.post<ReportBucket[]>(`/api/v1/records/${encodeURIComponent(entity)}/aggregate`, { filter, groupBy, sum })
}

export async function runReport(spec: ReportSpec, page = 0, onProgress?: (progress: PageProgress) => void): Promise<ReportRunResult> {
  if (spec.reportType === 'list') {
    const result = await getReportRows(spec.targetEntity, spec.filter, page)
    return { rows: result.items, total: result.total }
  }
  if (spec.chartType === 'line' && spec.trendDateField) {
    const points = new Map<string, number>()
    const size = 200
    let loaded = 0
    for (let number = 0; ; number++) {
      const result = await queryRecords(spec.targetEntity, {
        filter: spec.filter,
        sort: [{ field: spec.trendDateField, dir: 'asc' }],
        page: { size, number },
      })
      for (const row of result.items) {
        const rawDate = row[spec.trendDateField]
        if (typeof rawDate !== 'string' || !rawDate) continue
        const month = rawDate.slice(0, 7)
        const rawValue = spec.sumField ? row[spec.sumField] : 1
        const value = typeof rawValue === 'object' && rawValue !== null
          ? Number((rawValue as { amount?: string; value?: string }).amount ?? (rawValue as { value?: string }).value ?? 0)
          : Number(rawValue ?? 0)
        points.set(month, (points.get(month) ?? 0) + value)
      }
      loaded += result.items.length
      onProgress?.({ loaded, total: result.totalCapped ? undefined : result.total })
      if (result.items.length < size) break
    }
    return { trend: [...points].sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({ label, value })) }
  }
  if (!spec.groupBy) return { buckets: [] }
  return { buckets: await getReportBuckets(spec.targetEntity, spec.filter, spec.groupBy, spec.sumField) }
}

/** Load every matching record in core-sized pages for a complete spreadsheet export. */
export async function allReportRows(spec: ReportSpec, onProgress?: (progress: PageProgress) => void): Promise<DataRecord[]> {
  const rows: DataRecord[] = []
  const size = 200
  for (let number = 0; ; number++) {
    const result = await queryRecords(spec.targetEntity, { filter: spec.filter, page: { size, number } })
    rows.push(...result.items)
    onProgress?.({ loaded: rows.length, total: result.totalCapped ? undefined : result.total })
    if (result.items.length < size) return rows
  }
}

export type { RecordPage }
