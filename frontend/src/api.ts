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
  sortField?: string | null
  sortDirection?: 'asc' | 'desc' | null
  showInEntity?: boolean
  assignees?: { id: string; name: string | null }[]
}
export type ReportAccess = { userIds: string[] }
export type ReportPermissions = { canEdit: boolean }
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
  sortField?: string
  sortDirection?: 'asc' | 'desc'
}
export type TrendPoint = { label: string; value: number }
export type ReportRunResult = {
  rows?: DataRecord[]
  total?: number
  totalCapped?: boolean
  sum?: number
  buckets?: ReportBucket[]
  trend?: TrendPoint[]
}
export type PageProgress = { loaded: number; total?: number }
const MAX_REPORT_ROWS = 10_000
const REPORT_ROW_LIMIT_MESSAGE = `Report překračuje limit ${MAX_REPORT_ROWS.toLocaleString('cs-CZ')} záznamů. Zpřesni filtry.`

export async function allRecords(entity: string, query: Omit<QueryRequest, 'page'>, size = 200) {
  const items: DataRecord[] = []
  let pageNumber = 0
  let cursor: string | null | undefined
  while (true) {
    const page = await queryRecords(entity, {
      ...query,
      page: { size, ...(cursor ? { cursor } : { number: pageNumber }) },
    })
    items.push(...page.items)
    if (page.nextCursor) {
      cursor = page.nextCursor
      continue
    }
    if (page.items.length < size || (page.total !== undefined && !page.totalCapped && items.length >= page.total)) {
      return items
    }
    cursor = undefined
    pageNumber += 1
  }
}

export function listReports() {
  return allRecords(REPORT_ENTITY, { sort: [{ field: 'name', dir: 'asc' }] })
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

export function getReportAccess(id: string) {
  return api.get<ReportAccess>(`/api/v1/ext/reports/${id}/access`)
}

export function getReportPermissions(id: string) {
  return api.get<ReportPermissions>(`/api/v1/ext/reports/${id}/permissions`)
}

export function saveReportAccess(id: string, userIds: string[]) {
  return api.put<ReportAccess>(`/api/v1/ext/reports/${id}/access`, { userIds })
}

export function getReportRows(
  entity: string,
  filter: FilterNode | undefined,
  page: number,
  size = 50,
  sortField?: string,
  sortDirection: 'asc' | 'desc' = 'asc',
) {
  const query: QueryRequest = {
    filter,
    ...(sortField ? { sort: [{ field: sortField, dir: sortDirection }] } : {}),
    page: { size, number: page },
  }
  return queryRecords(entity, query)
}

export function getReportBuckets(entity: string, filter: FilterNode | undefined, groupBy: string, sum?: string) {
  return api.post<ReportBucket[]>(`/api/v1/records/${encodeURIComponent(entity)}/aggregate`, { filter, groupBy, sum })
}

export function formatReportCount(total: number | undefined, totalCapped = false, fallback = 0): string {
  const formatted = (total ?? fallback).toLocaleString('cs-CZ')
  return totalCapped ? `${formatted}+` : formatted
}

export function reportCountForExport(total: number | undefined, totalCapped = false): number | string {
  return totalCapped ? formatReportCount(total, true) : (total ?? 0)
}

export async function runReport(
  spec: ReportSpec,
  page = 0,
  onProgress?: (progress: PageProgress) => void,
): Promise<ReportRunResult> {
  if (spec.reportType === 'list') {
    const result = await getReportRows(spec.targetEntity, spec.filter, page, 50, spec.sortField, spec.sortDirection)
    return { rows: result.items, total: result.total, totalCapped: result.totalCapped }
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
      assertReportRowLimit(loaded, result.items.length, result.total, result.totalCapped)
      for (const row of result.items) {
        const rawDate = row[spec.trendDateField]
        if (typeof rawDate !== 'string' || !rawDate) continue
        const month = rawDate.slice(0, 7)
        const rawValue = spec.sumField ? row[spec.sumField] : 1
        const value =
          typeof rawValue === 'object' && rawValue !== null
            ? Number(
                (rawValue as { amount?: string; value?: string }).amount ?? (rawValue as { value?: string }).value ?? 0,
              )
            : Number(rawValue ?? 0)
        points.set(month, (points.get(month) ?? 0) + value)
      }
      loaded += result.items.length
      onProgress?.({ loaded, total: result.totalCapped ? undefined : result.total })
      if (result.items.length < size) break
    }
    return { trend: [...points].sort(([a], [b]) => a.localeCompare(b)).map(([label, value]) => ({ label, value })) }
  }
  if (!spec.groupBy) {
    if (!spec.sumField) {
      const result = await getReportRows(spec.targetEntity, spec.filter, 0, 1)
      if (result.total === undefined) throw new Error('Počet záznamů se nepodařilo určit.')
      return { total: result.total, totalCapped: result.totalCapped }
    }
    let total = 0
    let sum = 0
    const size = 200
    for (let number = 0; ; number++) {
      const result = await queryRecords(spec.targetEntity, {
        filter: spec.filter,
        page: { size, number },
      })
      assertReportRowLimit(total, result.items.length, result.total, result.totalCapped)
      for (const row of result.items) sum += numericValue(row[spec.sumField])
      total += result.items.length
      onProgress?.({ loaded: total, total: result.totalCapped ? undefined : result.total })
      if (result.items.length < size) return { total, sum }
    }
  }
  return { buckets: await getReportBuckets(spec.targetEntity, spec.filter, spec.groupBy, spec.sumField) }
}

/** Load every matching record in core-sized pages for a complete spreadsheet export. */
export async function allReportRows(
  spec: ReportSpec,
  onProgress?: (progress: PageProgress) => void,
): Promise<DataRecord[]> {
  const rows: DataRecord[] = []
  const size = 200
  for (let number = 0; ; number++) {
    const result = await queryRecords(spec.targetEntity, {
      filter: spec.filter,
      ...(spec.sortField ? { sort: [{ field: spec.sortField, dir: spec.sortDirection ?? 'asc' }] } : {}),
      page: { size, number },
    })
    assertReportRowLimit(rows.length, result.items.length, result.total, result.totalCapped)
    rows.push(...result.items)
    onProgress?.({ loaded: rows.length, total: result.totalCapped ? undefined : result.total })
    if (result.items.length < size) return rows
  }
}

function assertReportRowLimit(loaded: number, incoming: number, total?: number, totalCapped?: boolean) {
  if (totalCapped || (total !== undefined && total > MAX_REPORT_ROWS) || loaded + incoming > MAX_REPORT_ROWS) {
    throw new Error(REPORT_ROW_LIMIT_MESSAGE)
  }
}

function numericValue(value: unknown): number {
  const raw =
    typeof value === 'object' && value !== null
      ? ((value as { amount?: unknown; value?: unknown }).amount ?? (value as { value?: unknown }).value)
      : value
  const parsed = Number(raw ?? 0)
  return Number.isFinite(parsed) ? parsed : 0
}

export type { RecordPage }
