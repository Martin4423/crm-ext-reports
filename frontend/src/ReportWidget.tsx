import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useRecord, useRecordQuery, type WidgetProps, type WidgetSettingsProps } from '@arnoldcss/sdk'
import ReportChart, { bucketPoints } from './ReportChart'
import { runReport, type ReportDefinition } from './api'
import { reportSpec } from './reportSpec'

export { reportSpec } from './reportSpec'

type Options = { reportId?: string }

export function ReportWidgetSettings({ options, onChange }: WidgetSettingsProps<Options>) {
  const reports = useRecordQuery('ReportDefinition', {
    sort: [{ field: 'name', dir: 'asc' }],
    page: { size: 100, number: 0 },
  })
  return (
    <label className="grid gap-2 p-3 text-sm">
      <span>Report</span>
      <select
        aria-label="Report"
        className="rounded-md border bg-background px-3 py-2"
        value={options.reportId ?? ''}
        onChange={(event) => onChange({ ...options, reportId: event.target.value })}
      >
        <option value="">Vyber report…</option>
        {(reports.data?.items ?? []).map((record) => (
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
      {!reports.isLoading && !reports.isError && !reports.data?.items.length && (
        <span className="text-xs text-muted-foreground">Nejdřív ulož report na stránce Reporty.</span>
      )}
    </label>
  )
}

export default function ReportWidget({ options }: WidgetProps<Options>) {
  const query = useRecord('ReportDefinition', options.reportId)
  const report = query.data as ReportDefinition | undefined
  const spec = useMemo(() => (report ? reportSpec(report) : undefined), [report])
  const result = useQuery({
    queryKey: ['reports', 'widget', report?.id, report?.updatedAt],
    queryFn: () => runReport(spec!),
    enabled: !!spec,
    staleTime: 60_000,
  })
  if (!options.reportId)
    return <p className="p-4 text-sm text-muted-foreground">V nastavení widgetu vyber uložený report.</p>
  if (query.isLoading || (report && result.isLoading))
    return <p className="p-4 text-sm text-muted-foreground">Načítám report…</p>
  if (query.isError || result.isError)
    return (
      <p role="alert" className="p-4 text-sm text-destructive">
        Report se nepodařilo načíst. Zkontroluj, že ho stále můžeš zobrazit a že definice je platná.
      </p>
    )
  if (!report || !result.data)
    return (
      <p className="p-4 text-sm text-muted-foreground">
        Vybraný report už není dostupný. Vyber jiný report v nastavení widgetu.
      </p>
    )
  if (report.reportType === 'summary') {
    const points = result.data.buckets
      ? bucketPoints(result.data.buckets, Boolean(report.sumField))
      : (result.data.trend ?? [])
    if (report.chartType && report.chartType !== 'none')
      return (
        <div className="p-3">
          <ReportChart type={report.chartType} points={points} />
        </div>
      )
    if (!result.data.buckets && !result.data.trend)
      return (
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <div>
            <p className="text-xs text-muted-foreground">Počet záznamů</p>
            <strong className="text-2xl tabular-nums">{(result.data.total ?? 0).toLocaleString('cs-CZ')}</strong>
          </div>
          {report.sumField && (
            <div>
              <p className="text-xs text-muted-foreground">Celkový součet</p>
              <strong className="text-2xl tabular-nums">{(result.data.sum ?? 0).toLocaleString('cs-CZ')}</strong>
            </div>
          )}
        </div>
      )
    return (
      <ul className="grid gap-2 p-4 text-sm">
        {(result.data.buckets ?? []).slice(0, 8).map((bucket, index) => (
          <li key={index} className="flex justify-between gap-2">
            <span className="truncate">{bucket.name ?? String(bucket.key ?? '')}</span>
            <strong>{report.sumField ? bucket.sum : bucket.count}</strong>
          </li>
        ))}
      </ul>
    )
  }
  return (
    <p className="p-4 text-2xl font-semibold tabular-nums">
      {(result.data.total ?? result.data.rows?.length ?? 0).toLocaleString('cs-CZ')}{' '}
      <span className="text-sm font-normal text-muted-foreground">záznamů</span>
    </p>
  )
}
