import type { ReportDefinition } from './api'

/** Převod uložené definice na dotaz, který sdílí stránka reportů i dashboard widget. */
export function reportSpec(report: ReportDefinition) {
  const stored = parseFilters(report.filtersJson)
  const filters = stored?.filters ?? []
  return {
    targetEntity: report.targetEntity,
    reportType: report.reportType ?? 'list',
    columns: parseColumns(report.columnsJson),
    filter: filters.length === 0 ? undefined : stored?.operator === 'or' ? { or: filters } : { and: filters },
    groupBy: report.groupBy ?? undefined,
    sumField: report.sumField ?? undefined,
    chartType: report.chartType ?? 'none',
    trendDateField: report.trendDateField ?? undefined,
    sortField: report.sortField ?? undefined,
    sortDirection: report.sortDirection ?? 'asc',
  } as const
}

function parseColumns(value: unknown): string[] {
  if (typeof value !== 'string') return []
  try {
    return JSON.parse(value) as string[]
  } catch {
    return []
  }
}

function parseFilters(
  value: unknown,
): { operator?: 'and' | 'or'; filters?: { field: string; op: string; value?: unknown }[] } | undefined {
  if (typeof value !== 'string') return undefined
  try {
    return JSON.parse(value) as { operator?: 'and' | 'or'; filters?: { field: string; op: string; value?: unknown }[] }
  } catch {
    return undefined
  }
}
