import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRecord, useRecordQuery, type WidgetProps, type WidgetSettingsProps } from '@arnoldcss/sdk'
import ReportChart, { bucketPoints } from './ReportChart'
import { runReport, type ReportDefinition } from './api'

type Options = { reportId?: string }

export function ReportWidgetSettings({ options, onChange }: WidgetSettingsProps<Options>) {
  const reports = useRecordQuery('ReportDefinition', { sort: [{ field: 'name', dir: 'asc' }], page: { size: 100, number: 0 } })
  return <label className="grid gap-2 p-3 text-sm"><span>Report</span><select className="rounded-md border bg-background px-3 py-2" value={options.reportId ?? ''} onChange={(event) => onChange({ ...options, reportId: event.target.value })}><option value="">Vyber report…</option>{(reports.data?.items ?? []).map((record) => <option key={record.id} value={record.id}>{String(record.name ?? '')}</option>)}</select></label>
}

export default function ReportWidget({ options }: WidgetProps<Options>) {
  const query = useRecord('ReportDefinition', options.reportId)
  const report = query.data as ReportDefinition | undefined
  const spec = useMemo(() => report ? reportSpec(report) : undefined, [report])
  const result = useQuery({
    queryKey: ['reports', 'widget', report?.id, report?.updatedAt],
    queryFn: () => runReport(spec!),
    enabled: !!spec,
    staleTime: 60_000,
  })
  if (!options.reportId) return <p className="p-4 text-sm text-muted-foreground">V nastavení widgetu vyber report.</p>
  if (query.isLoading || result.isLoading) return <p className="p-4 text-sm text-muted-foreground">Načítám report…</p>
  if (result.error) return <p className="p-4 text-sm text-destructive">Report se nepodařilo načíst.</p>
  if (!report || !result.data) return null
  if (report.reportType === 'summary') {
    const points = result.data.buckets ? bucketPoints(result.data.buckets, Boolean(report.sumField)) : result.data.trend ?? []
    if (report.chartType && report.chartType !== 'none') return <div className="p-3"><ReportChart type={report.chartType} points={points}/></div>
    return <ul className="grid gap-2 p-4 text-sm">{(result.data.buckets ?? []).slice(0, 8).map((bucket, index) => <li key={index} className="flex justify-between gap-2"><span className="truncate">{bucket.name ?? String(bucket.key ?? '')}</span><strong>{report.sumField ? bucket.sum : bucket.count}</strong></li>)}</ul>
  }
  return <p className="p-4 text-2xl font-semibold tabular-nums">{(result.data.total ?? result.data.rows?.length ?? 0).toLocaleString('cs-CZ')} <span className="text-sm font-normal text-muted-foreground">záznamů</span></p>
}

export function reportSpec(report: ReportDefinition) {
  const stored = parseFilters(report.filtersJson)
  return {
    targetEntity: report.targetEntity,
    reportType: report.reportType ?? 'list',
    columns: parseColumns(report.columnsJson),
    filter: stored?.operator === 'or' ? { or: stored.filters ?? [] } : stored?.filters?.length ? { and: stored.filters } : undefined,
    groupBy: report.groupBy ?? undefined,
    sumField: report.sumField ?? undefined,
    chartType: report.chartType ?? 'none',
    trendDateField: report.trendDateField ?? undefined,
  } as const
}

function parseColumns(value: unknown): string[] { if (typeof value !== 'string') return []; try { return JSON.parse(value) as string[] } catch { return [] } }
function parseFilters(value: unknown): { operator?: 'and' | 'or'; filters?: { field: string; op: string; value?: unknown }[] } | undefined {
  if (typeof value !== 'string') return undefined
  try { return JSON.parse(value) as { operator?: 'and' | 'or'; filters?: { field: string; op: string; value?: unknown }[] } } catch { return undefined }
}
