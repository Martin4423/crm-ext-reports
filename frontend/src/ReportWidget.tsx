import { useMemo, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { RefreshCw } from 'lucide-react'
import { useMeta, useRecord, type WidgetProps, type WidgetSettingsProps } from '@arnoldcss/sdk'
import ReportChart, { bucketLabel, bucketPoints } from './ReportChart'
import { formatReportCount, listReports, runReport, type ReportDefinition } from './api'
import { reportSpec } from './reportSpec'
import { useCompactContainer } from './useCompactContainer'

export { reportSpec } from './reportSpec'

type Options = { reportId?: string; refreshIntervalMinutes?: number }
const REFRESH_INTERVALS = [0, 1, 5, 15, 30] as const

export function ReportWidgetSettings({ options, onChange }: WidgetSettingsProps<Options>) {
  const reports = useQuery({
    queryKey: ['reports', 'definitions'],
    queryFn: listReports,
  })
  return (
    <div className="grid gap-3 p-3 text-sm">
      <label className="grid gap-2">
        <span>Report</span>
        <select
          aria-label="Report"
          className="rounded-md border bg-background px-3 py-2"
          value={options.reportId ?? ''}
          onChange={(event) => onChange({ ...options, reportId: event.target.value })}
        >
          <option value="">Vyber report…</option>
          {(reports.data ?? []).map((record) => (
            <option key={record.id} value={record.id}>
              {String(record.name ?? '')}
            </option>
          ))}
        </select>
        {reports.isLoading && <span className="text-xs text-muted-foreground">Načítám uložené reporty…</span>}
        {reports.isError && (
          <span role="alert" className="text-xs text-destructive">
            Seznam reportů se nepodařilo načíst.
          </span>
        )}
        {!reports.isLoading && !reports.isError && !reports.data?.length && (
          <span className="text-xs text-muted-foreground">Nejdřív ulož report na stránce Reporty.</span>
        )}
      </label>
      <label className="grid gap-2">
        <span>Automatické obnovení</span>
        <select
          aria-label="Automatické obnovení"
          className="rounded-md border bg-background px-3 py-2"
          value={options.refreshIntervalMinutes ?? 0}
          onChange={(event) => onChange({ ...options, refreshIntervalMinutes: Number(event.target.value) })}
        >
          {REFRESH_INTERVALS.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes === 0 ? 'Vypnuto' : `Každých ${minutes} min`}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}

export default function ReportWidget({ options }: WidgetProps<Options>) {
  const { ref, compact, width } = useCompactContainer<HTMLDivElement>()
  const meta = useMeta()
  const query = useRecord('ReportDefinition', options.reportId)
  const report = query.data as ReportDefinition | undefined
  const targetFields = meta.entities[report?.targetEntity ?? '']?.fields ?? {}
  const spec = useMemo(() => (report ? reportSpec(report) : undefined), [report])
  const result = useQuery({
    queryKey: ['reports', 'widget', report?.id, report?.updatedAt],
    queryFn: () => runReport(spec!),
    enabled: !!spec,
    staleTime: 60_000,
    refetchInterval: options.refreshIntervalMinutes ? options.refreshIntervalMinutes * 60_000 : false,
    refetchIntervalInBackground: false,
  })
  const frame = (children: ReactNode, refreshable = false) => (
    <div
      ref={ref}
      className="flex min-h-full w-full min-w-0 flex-col"
      data-report-layout={compact ? 'compact' : 'wide'}
    >
      {refreshable && (
        <div className="flex justify-end px-3 pt-2">
          <button
            type="button"
            aria-label="Obnovit report"
            title="Obnovit report"
            disabled={result.isFetching}
            onClick={() => void result.refetch()}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-wait disabled:opacity-70"
          >
            <RefreshCw className={`size-3.5 ${result.isFetching ? 'animate-spin' : ''}`} />
            Obnovit
          </button>
        </div>
      )}
      {children}
    </div>
  )

  if (!options.reportId)
    return frame(<p className="p-4 text-sm text-muted-foreground">V nastavení widgetu vyber uložený report.</p>)
  if (query.isLoading || (report && result.isLoading))
    return frame(<p className="p-4 text-sm text-muted-foreground">Načítám report…</p>)
  if (query.isError || result.isError)
    return frame(
      <p role="alert" className="p-4 text-sm text-destructive">
        Report se nepodařilo načíst. Zkontroluj, že ho stále můžeš zobrazit a že definice je platná.
      </p>,
      !!report,
    )
  if (!report || !result.data)
    return frame(
      <p className="p-4 text-sm text-muted-foreground">
        Vybraný report už není dostupný. Vyber jiný report v nastavení widgetu.
      </p>,
    )
  if (report.reportType === 'summary') {
    const points = result.data.buckets
      ? bucketPoints(result.data.buckets, Boolean(report.sumField), targetFields[report.groupBy ?? ''])
      : (result.data.trend ?? [])
    if (report.chartType && report.chartType !== 'none')
      return frame(
        <div className="min-w-0 p-3">
          <ReportChart type={report.chartType} points={points} />
        </div>,
        true,
      )
    if (!result.data.buckets && !result.data.trend)
      return frame(
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-1 p-4 text-center">
          <p className="text-sm text-muted-foreground">{report.sumField ? 'Celkový součet' : 'Počet záznamů'}</p>
          <strong
            className="block max-w-full font-semibold leading-tight tabular-nums"
            style={{
              fontSize: `${Math.max(22, Math.min(72, width * 0.07))}px`,
              overflowWrap: 'anywhere',
            }}
          >
            {report.sumField
              ? (result.data.sum ?? 0).toLocaleString('cs-CZ')
              : formatReportCount(result.data.total, result.data.totalCapped)}
          </strong>
        </div>,
        true,
      )
    return frame(
      <ul className="grid min-w-0 gap-2 p-4 text-sm">
        {(result.data.buckets ?? []).slice(0, 8).map((bucket, index) => (
          <li key={index} className="flex justify-between gap-2">
            <span className={compact ? 'min-w-0 break-words' : 'min-w-0 truncate'}>
              {bucketLabel(bucket, targetFields[report.groupBy ?? ''])}
            </span>
            <strong className="shrink-0 tabular-nums">{report.sumField ? bucket.sum : bucket.count}</strong>
          </li>
        ))}
      </ul>,
      true,
    )
  }
  return frame(
    <p className="p-4 text-2xl font-semibold tabular-nums">
      {formatReportCount(result.data.total, result.data.totalCapped, result.data.rows?.length ?? 0)}{' '}
      <span className="text-sm font-normal text-muted-foreground">záznamů</span>
    </p>,
    true,
  )
}
