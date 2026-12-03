import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useMeta, useRecordQuery, type DataRecord, type EntityDef } from '@arnoldcss/sdk'
import { runReport } from './api'
import { reportSpec } from './ReportWidget'
import type { ReportDefinition } from './api'

export default function ReportContextPanel({ entity }: { entity: EntityDef; record: DataRecord; onChanged: () => void }) {
  const meta = useMeta()
  const reports = useRecordQuery('ReportDefinition', {
    filter: { field: 'targetEntity', op: 'eq', value: entity.name },
    sort: [{ field: 'name', dir: 'asc' }], page: { size: 3, number: 0 },
  })
  const items = (reports.data?.items ?? []) as ReportDefinition[]
  if (!items.length) return null
  return <section className="rounded-lg border p-4"><h2 className="mb-3 text-sm font-semibold">Reporty · {meta.entities[entity.name]?.labelPlural.cs ?? entity.name}</h2><div className="grid gap-3">{items.map((report) => <ContextReport key={report.id} report={report}/>)}</div></section>
}

function ContextReport({ report }: { report: ReportDefinition }) {
  const spec = useMemo(() => reportSpec(report), [report])
  const result = useQuery({ queryKey: ['reports', 'context', report.id, report.updatedAt], queryFn: () => runReport(spec), staleTime: 60_000 })
  const number = report.reportType === 'summary'
    ? result.data?.buckets?.reduce((sum, bucket) => sum + bucket.count, 0) ?? result.data?.trend?.reduce((sum, point) => sum + point.value, 0) ?? 0
    : result.data?.total ?? result.data?.rows?.length ?? 0
  return <div className="flex items-center justify-between gap-3 rounded-md bg-muted/40 px-3 py-2"><span className="truncate text-sm">{report.name}</span><strong className="tabular-nums">{result.isLoading ? '…' : number.toLocaleString('cs-CZ')}</strong></div>
}
