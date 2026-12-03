import { createRoot, type Root } from 'react-dom/client'
import { createPortal } from 'react-dom'
import { useEffect, useMemo, useState } from 'react'
import { BarChart3, RefreshCw, X } from 'lucide-react'
import { api, queryRecords, type DataRecord, type Metadata } from '@arnoldcss/sdk'
import { reportSpec } from './reportSpec'
import { runReport, type ReportDefinition, type ReportRunResult } from './api'
import ReportChart, { bucketPoints } from './ReportChart'

const PREF_PREFIX = 'crm.listReport'
const number = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 })

type ToolbarProps = { entity: string; panel: HTMLElement }
type SessionInfo = { user: { id: string; locale?: string | null } }
type Mount = { toolbar: HTMLElement; buttonHost: HTMLElement; panel: HTMLElement; root: Root; entity: string }
let active: Mount | undefined
let observer: MutationObserver | undefined

/** Module-only bridge into the existing list toolbar; no core source changes required. */
export function installEntityReportToolbar() {
  if (typeof document === 'undefined' || observer) return
  const sync = () => {
    const match = window.location.pathname.match(/^\/r\/([^/]+)\/?$/)
    const entity = match ? decodeURIComponent(match[1]!) : undefined
    const toolbars = entity
      ? [...document.querySelectorAll<HTMLInputElement>('input[aria-label^="Search"], input[aria-label^="Hledat"]')]
          .map((input) => {
            let parent = input.parentElement
            while (parent && !parent.classList.contains('mb-3')) parent = parent.parentElement
            return parent
          })
          .filter((parent): parent is HTMLElement => Boolean(parent?.querySelector('.sm\\:ml-auto')))
      : []
    const toolbar = toolbars[0]
    if (!entity || !toolbar) {
      unmount()
      return
    }
    const rightGroup = toolbar.querySelector<HTMLElement>('.sm\\:ml-auto')!
    if (active?.toolbar === toolbar && active.entity === entity && active.buttonHost.isConnected) return
    unmount()
    const buttonHost = document.createElement('div')
    const panel = document.createElement('div')
    panel.className = 'mb-3'
    rightGroup.append(buttonHost)
    toolbar.after(panel)
    const root = createRoot(buttonHost)
    active = { toolbar, buttonHost, panel, root, entity }
    root.render(<EntityReportToolbar entity={entity} panel={panel} />)
  }
  observer = new MutationObserver(sync)
  observer.observe(document.body, { childList: true, subtree: true })
  window.addEventListener('popstate', sync)
  sync()
}

function unmount() {
  if (!active) return
  active.root.unmount()
  active.buttonHost.remove()
  active.panel.remove()
  active = undefined
}

function EntityReportToolbar({ entity, panel }: ToolbarProps) {
  const [user, setUser] = useState<SessionInfo['user'] | null>(null)
  const [metadata, setMetadata] = useState<Metadata | null>(null)
  const [reports, setReports] = useState<ReportDefinition[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [open, setOpen] = useState(false)
  const [result, setResult] = useState<ReportRunResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [refreshKey, setRefreshKey] = useState(0)
  const selected = reports.find((report) => report.id === selectedId)
  const preferenceKey = user ? `${PREF_PREFIX}.${user.id}.${entity}` : ''

  useEffect(() => {
    let cancelled = false
    Promise.all([api.get<SessionInfo>('/api/v1/auth/session'), api.get<Metadata>('/api/v1/metadata')])
      .then(([session, meta]) => {
        if (cancelled) return
        setUser(session.user)
        setMetadata(meta)
        const key = `${PREF_PREFIX}.${session.user.id}.${entity}`
        setSelectedId(localStorage.getItem(key) ?? '')
      })
      .catch((cause: unknown) => !cancelled && setError(errorText(cause)))
    queryRecords('ReportDefinition', {
      filter: {
        and: [
          { field: 'targetEntity', op: 'eq', value: entity },
          { field: 'showInEntity', op: 'eq', value: true },
        ],
      },
      sort: [{ field: 'name', dir: 'asc' }],
      page: { size: 200, number: 0 },
    })
      .then((page) => !cancelled && setReports(page.items as ReportDefinition[]))
      .catch((cause: unknown) => !cancelled && setError(errorText(cause)))
    return () => {
      cancelled = true
    }
  }, [entity])

  useEffect(() => {
    if (!open || !selected) return
    let cancelled = false
    runReport(reportSpec(selected), 0)
      .then((value) => !cancelled && setResult(value))
      .catch((cause: unknown) => !cancelled && setError(errorText(cause)))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [open, selected, refreshKey])

  const labels = useMemo(() => metadata?.entities[entity]?.fields ?? {}, [metadata, entity])
  const setSelected = (id: string) => {
    setSelectedId(id)
    setResult(null)
    setError('')
    setLoading(Boolean(id && open))
    if (preferenceKey) {
      if (id) localStorage.setItem(preferenceKey, id)
      else localStorage.removeItem(preferenceKey)
    }
  }

  const button = (
    <button
      type="button"
      className={`inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm ${open ? 'bg-accent' : 'bg-background hover:bg-accent'}`}
      aria-expanded={open}
      onClick={() => {
        const nextOpen = !open
        setOpen(nextOpen)
        if (nextOpen && selected) {
          setLoading(true)
          setError('')
        }
      }}
    >
      <BarChart3 size={16} />
      Report{selected ? <span className="max-w-32 truncate text-muted-foreground">· {selected.name}</span> : null}
    </button>
  )

  return (
    <>
      {button}
      {open &&
        createPortal(
          <section className="rounded-lg border bg-card p-4 shadow-sm" aria-label="Report v seznamu entity">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <label className="shrink-0 text-sm font-medium" htmlFor={`entity-report-${entity}`}>
                  Report
                </label>
                <select
                  id={`entity-report-${entity}`}
                  className="min-w-0 max-w-xl flex-1 rounded-md border bg-background px-3 py-2 text-sm"
                  value={selectedId}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  <option value="">Vyber report…</option>
                  {reports.map((report) => (
                    <option key={report.id} value={report.id}>
                      {report.name}
                    </option>
                  ))}
                </select>
                {selected && (
                  <button
                    type="button"
                    className="inline-flex size-9 items-center justify-center rounded-md border"
                    aria-label="Zrušit vybraný report"
                    title="Zrušit výběr"
                    onClick={() => setSelected('')}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2">
                {selected && (
                  <button
                    type="button"
                    className="inline-flex size-9 items-center justify-center rounded-md border"
                    aria-label="Obnovit report"
                    title="Obnovit report"
                    onClick={() => {
                      setLoading(true)
                      setError('')
                      setRefreshKey((key) => key + 1)
                    }}
                  >
                    <RefreshCw size={16} />
                  </button>
                )}
                <button
                  type="button"
                  className="rounded-md px-2 py-2 text-sm text-muted-foreground hover:bg-accent"
                  onClick={() => setOpen(false)}
                >
                  Skrýt
                </button>
              </div>
            </div>
            {error && (
              <p role="alert" className="mt-3 text-sm text-destructive">
                {error}
              </p>
            )}
            {!error && !reports.length && (
              <p className="mt-3 text-sm text-muted-foreground">
                Pro tuto entitu nejsou povolené žádné kompaktní reporty.
              </p>
            )}
            {loading && <p className="mt-3 text-sm text-muted-foreground">Načítám report…</p>}
            {selected && result && !loading && <CompactReport report={selected} result={result} labels={labels} />}
          </section>,
          panel,
        )}
    </>
  )
}

function CompactReport({
  report,
  result,
  labels,
}: {
  report: ReportDefinition
  result: ReportRunResult
  labels: Metadata['entities'][string]['fields']
}) {
  if (result.trend) return <ReportChart type="line" points={result.trend} />
  if (result.buckets) {
    const points = bucketPoints(result.buckets, Boolean(report.sumField))
    if (report.chartType === 'pie' || report.chartType === 'bar')
      return <ReportChart type={report.chartType} points={points} />
    return <SummaryList points={points} />
  }
  if (report.reportType === 'summary') {
    const value = report.sumField ? (result.sum ?? 0) : (result.total ?? 0)
    return (
      <div className="py-6 text-center">
        <div className="text-xs text-muted-foreground">
          {report.sumField ? fieldName(report.sumField, labels) : 'Počet záznamů'}
        </div>
        <strong className="block break-all text-4xl font-semibold tabular-nums sm:text-5xl">
          {number.format(value)}
        </strong>
      </div>
    )
  }
  const columns = parseColumns(report.columnsJson, result.rows?.[0])
  const rows = result.rows ?? []
  return (
    <div className="mt-3 overflow-x-auto rounded-md border">
      {rows.length ? (
        <table className="w-full text-left text-xs">
          <thead className="bg-muted/50">
            <tr>
              {columns.map((field) => (
                <th key={field} className="whitespace-nowrap px-3 py-2 font-medium">
                  {fieldName(field, labels)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 6).map((row, index) => (
              <tr key={String(row.id ?? index)} className="border-t">
                {columns.map((field) => (
                  <td key={field} className="max-w-64 truncate px-3 py-2" title={displayValue(row[field])}>
                    {displayValue(row[field])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="p-4 text-sm text-muted-foreground">Pro tento report nejsou žádné záznamy.</p>
      )}
      <p className="border-t px-3 py-2 text-xs text-muted-foreground">
        Zobrazeno {Math.min(rows.length, 6)} z {number.format(result.total ?? rows.length)}
      </p>
    </div>
  )
}

function SummaryList({ points }: { points: { label: string; value: number }[] }) {
  return (
    <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {points.map((point) => (
        <li key={point.label} className="flex min-w-0 justify-between gap-3 rounded-md bg-muted/40 px-3 py-2 text-sm">
          <span className="truncate text-muted-foreground" title={point.label}>
            {point.label}
          </span>
          <strong className="shrink-0 tabular-nums">{number.format(point.value)}</strong>
        </li>
      ))}
    </ul>
  )
}

function parseColumns(json?: string | null, row?: DataRecord) {
  try {
    const columns = json ? (JSON.parse(json) as string[]) : []
    return columns.length
      ? columns.slice(0, 6)
      : Object.keys(row ?? {})
          .filter((key) => key !== 'id')
          .slice(0, 4)
  } catch {
    return Object.keys(row ?? {})
      .filter((key) => key !== 'id')
      .slice(0, 4)
  }
}

function fieldName(field: string, fields: Metadata['entities'][string]['fields']) {
  return fields[field]?.label?.cs ?? fields[field]?.label?.en ?? field.replace(/([a-z])([A-Z])/g, '$1 $2')
}

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'object') {
    const obj = value as { name?: unknown; amount?: unknown; value?: unknown }
    if (obj.name) return String(obj.name)
    if (obj.amount !== undefined || obj.value !== undefined) return number.format(Number(obj.amount ?? obj.value))
    return ''
  }
  return typeof value === 'number' ? number.format(value) : String(value)
}

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Report se nepodařilo načíst.'
}
