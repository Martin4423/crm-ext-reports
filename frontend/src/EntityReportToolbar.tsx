import { createRoot, type Root } from 'react-dom/client'
import { createPortal } from 'react-dom'
import { useEffect, useMemo, useState } from 'react'
import { BarChart3, RefreshCw, X } from 'lucide-react'
import { api, renderValue, type DataRecord, type Metadata } from '@arnoldcss/sdk'
import { reportSpec } from './reportSpec'
import { allRecords, formatReportCount, runReport, type ReportDefinition, type ReportRunResult } from './api'
import ReportChart, { bucketPoints, fieldValueText } from './ReportChart'

const PREF_PREFIX = 'crm.listReport'
const number = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 2 })

type ToolbarProps = { entity: string; panel: HTMLElement }
type SessionInfo = { user: { id: string; locale?: string | null } }
type EntitySetting = { enabled: boolean }
type Mount = { container: HTMLElement; host: HTMLElement; panel?: HTMLElement; root: Root; entity: string }
let listMount: Mount | undefined
let adminMount: Mount | undefined
let observer: MutationObserver | undefined

/** Module-only bridge into list and entity-settings UI, without changing core source. */
export function installEntityReportToolbar() {
  if (typeof document === 'undefined' || observer) return
  const sync = () => {
    syncListToolbar()
    syncAdminSetting()
  }
  observer = new MutationObserver(sync)
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state'] })
  window.addEventListener('popstate', sync)
  document.addEventListener('click', (event) => {
    if ((event.target as Element | null)?.closest('[role="tab"]')) window.setTimeout(sync, 0)
  })
  sync()
}

function syncListToolbar() {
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
    removeMount('list')
    return
  }
  if (listMount?.container === toolbar && listMount.entity === entity && listMount.host.isConnected) return
  removeMount('list')
  const host = document.createElement('div')
  const panel = document.createElement('div')
  panel.className = 'mb-3'
  toolbar.querySelector('.sm\\:ml-auto')!.append(host)
  toolbar.after(panel)
  const root = createRoot(host)
  listMount = { container: toolbar, host, panel, root, entity }
  root.render(<EntityReportToolbar entity={entity} panel={panel} />)
}

function syncAdminSetting() {
  const match = window.location.pathname.match(/^\/admin\/entities\/([^/]+)\/?$/)
  const entity = match ? decodeURIComponent(match[1]!) : undefined
  const selectedTab = document.querySelector<HTMLElement>('[role="tab"][data-state="active"]')
  const selectedTabName = selectedTab?.textContent?.trim()
  const panelId = selectedTab?.getAttribute('aria-controls')
  const panel =
    ['Nastavení', 'Settings'].includes(selectedTabName ?? '') && panelId ? document.getElementById(panelId) : undefined
  if (!entity || !panel) {
    removeMount('admin')
    return
  }
  if (adminMount?.container === panel && adminMount.entity === entity && adminMount.host.isConnected) return
  removeMount('admin')
  const host = document.createElement('div')
  panel.append(host)
  const root = createRoot(host)
  adminMount = { container: panel, host, root, entity }
  root.render(<EntityReportSetting entity={entity} />)
}

function removeMount(which: 'list' | 'admin') {
  const current = which === 'list' ? listMount : adminMount
  if (!current) return
  current.root.unmount()
  current.host.remove()
  current.panel?.remove()
  if (which === 'list') listMount = undefined
  else adminMount = undefined
}

function EntityReportSetting({ entity }: { entity: string }) {
  const [enabled, setEnabled] = useState(true)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    api
      .get<EntitySetting>(`/api/v1/ext/reports/entities/${encodeURIComponent(entity)}`)
      .then((setting) => !cancelled && setEnabled(setting.enabled))
      .catch((cause: unknown) => !cancelled && setError(errorText(cause)))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [entity])

  async function toggle(next: boolean) {
    setSaving(true)
    setError('')
    try {
      const setting = await api.put<EntitySetting>(`/api/v1/admin/ext/reports/entities/${encodeURIComponent(entity)}`, {
        enabled: next,
      })
      setEnabled(setting.enabled)
    } catch (cause) {
      setError(errorText(cause))
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mt-4 rounded-lg border p-4" aria-label="Nastavení reportů entity">
      <label className="flex cursor-pointer items-start gap-3 text-sm">
        <input
          type="checkbox"
          aria-label="Povolit reporty v seznamech entity"
          className="mt-0.5"
          checked={enabled}
          disabled={loading || saving}
          onChange={(event) => void toggle(event.target.checked)}
        />
        <span>
          <span className="block font-medium">Povolit reporty v seznamech entity</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Zobrazí uživatelům tlačítko Report v tabulce a Kanbanu této entity.
          </span>
        </span>
      </label>
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </section>
  )
}

function EntityReportToolbar({ entity, panel }: ToolbarProps) {
  const [user, setUser] = useState<SessionInfo['user'] | null>(null)
  const [metadata, setMetadata] = useState<Metadata | null>(null)
  const [reports, setReports] = useState<ReportDefinition[]>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [enabled, setEnabled] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [open, setOpen] = useState(false)
  const [results, setResults] = useState<Record<string, ReportRunResult>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [refreshKey, setRefreshKey] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const preferenceKey = user ? `${PREF_PREFIX}.${user.id}.${entity}` : ''
  const selectedReports = useMemo(
    () => reports.filter((report) => selectedIds.includes(report.id)),
    [reports, selectedIds],
  )
  const availableReports = reports.filter((report) => !selectedIds.includes(report.id))
  const labels = useMemo(() => metadata?.entities[entity]?.fields ?? {}, [metadata, entity])

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const [session, meta, setting] = await Promise.all([
          api.get<SessionInfo>('/api/v1/auth/session'),
          api.get<Metadata>('/api/v1/metadata'),
          api.get<EntitySetting>(`/api/v1/ext/reports/entities/${encodeURIComponent(entity)}`),
        ])
        if (cancelled) return
        setUser(session.user)
        setMetadata(meta)
        setEnabled(setting.enabled)
        if (setting.enabled) {
          const eligible = (await allRecords(
            'ReportDefinition',
            {
              filter: {
                and: [
                  { field: 'targetEntity', op: 'eq', value: entity },
                  { field: 'showInEntity', op: 'eq', value: true },
                ],
              },
              sort: [{ field: 'name', dir: 'asc' }],
            },
            200,
          )) as ReportDefinition[]
          if (cancelled) return
          const key = `${PREF_PREFIX}.${session.user.id}.${entity}`
          const stored = readSelection(localStorage.getItem(key))
          const ids = Array.isArray(stored)
            ? stored.filter((id): id is string => typeof id === 'string')
            : typeof stored === 'string'
              ? [stored]
              : []
          setReports(eligible)
          setSelectedIds(ids.filter((id) => eligible.some((report) => report.id === id)))
        }
      } catch (cause) {
        if (!cancelled) setError(errorText(cause))
      } finally {
        if (!cancelled) setLoaded(true)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [entity])

  useEffect(() => {
    if (!open || !selectedReports.length) return
    let cancelled = false
    const request = async (
      report: ReportDefinition,
    ): Promise<{ id: string; result?: ReportRunResult; error?: string }> => {
      try {
        const result = await runReport(reportSpec(report), 0)
        return { id: report.id, result }
      } catch (cause) {
        return { id: report.id, error: errorText(cause) }
      }
    }
    void Promise.all(selectedReports.map(request)).then((items) => {
      if (cancelled) return
      setResults((current) => {
        const next = { ...current }
        for (const item of items) if (item.result) next[item.id] = item.result
        return next
      })
      setErrors((current) => {
        const next = { ...current }
        for (const item of items) if (item.error) next[item.id] = item.error
        return next
      })
      setRefreshing(false)
    })
    return () => {
      cancelled = true
    }
  }, [open, selectedReports, refreshKey])

  function persistSelection(ids: string[]) {
    setSelectedIds(ids)
    setResults((current) => Object.fromEntries(Object.entries(current).filter(([id]) => ids.includes(id))))
    setErrors((current) => Object.fromEntries(Object.entries(current).filter(([id]) => ids.includes(id))))
    if (preferenceKey) localStorage.setItem(preferenceKey, JSON.stringify(ids))
  }

  const button =
    enabled && loaded ? (
      <button
        type="button"
        className={`inline-flex h-9 items-center gap-2 rounded-md border px-3 text-sm ${open ? 'bg-accent' : 'bg-background hover:bg-accent'}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <BarChart3 size={16} />
        Report
        {selectedIds.length > 0 && <span className="rounded-full bg-muted px-1.5 text-xs">{selectedIds.length}</span>}
      </button>
    ) : null

  return (
    <>
      {button}
      {open &&
        enabled &&
        createPortal(
          <section className="rounded-lg border bg-card p-4 shadow-sm" aria-label="Report v seznamu entity">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <label className="shrink-0 text-sm font-medium" htmlFor={`entity-report-${entity}`}>
                  Report
                </label>
                <select
                  id={`entity-report-${entity}`}
                  aria-label="Přidat report"
                  className="min-w-0 max-w-xl flex-1 rounded-md border bg-background px-3 py-2 text-sm"
                  value=""
                  onChange={(event) => {
                    if (event.target.value) persistSelection([...selectedIds, event.target.value])
                  }}
                >
                  <option value="">Přidat report…</option>
                  {availableReports.map((report) => (
                    <option key={report.id} value={report.id}>
                      {report.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                {selectedIds.length > 0 && (
                  <button
                    type="button"
                    className="inline-flex size-9 items-center justify-center rounded-md border"
                    aria-label="Obnovit reporty"
                    title="Obnovit reporty"
                    onClick={() => {
                      setRefreshing(true)
                      setErrors({})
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
            {!error && loaded && reports.length === 0 && (
              <p className="mt-3 text-sm text-muted-foreground">
                Pro tuto entitu nejsou žádné reporty označené pro kompaktní zobrazení.
              </p>
            )}
            {selectedReports.length > 0 && (
              <div
                className="mt-4 grid min-w-0 gap-3"
                style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 22rem), 1fr))' }}
              >
                {selectedReports.map((report) => (
                  <article key={report.id} className="min-w-0 rounded-md border p-3">
                    <header className="mb-1 flex min-w-0 items-center justify-between gap-2">
                      <h3 className="min-w-0 truncate text-sm font-medium" title={report.name}>
                        {report.name}
                      </h3>
                      <button
                        type="button"
                        className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
                        aria-label={`Odebrat report ${report.name}`}
                        onClick={() => persistSelection(selectedIds.filter((id) => id !== report.id))}
                      >
                        <X size={15} />
                      </button>
                    </header>
                    {errors[report.id] && (
                      <p role="alert" className="py-4 text-sm text-destructive">
                        {errors[report.id]}
                      </p>
                    )}
                    {!errors[report.id] && !results[report.id] && (
                      <p className="py-4 text-sm text-muted-foreground">Načítám report…</p>
                    )}
                    {results[report.id] && !errors[report.id] && (
                      <CompactReport report={report} result={results[report.id]!} labels={labels} />
                    )}
                    {refreshing && results[report.id] && (
                      <p className="text-right text-xs text-muted-foreground">Obnovuji…</p>
                    )}
                  </article>
                ))}
              </div>
            )}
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
    const points = bucketPoints(result.buckets, Boolean(report.sumField), labels[report.groupBy ?? ''])
    if (report.chartType === 'pie' || report.chartType === 'bar')
      return <ReportChart type={report.chartType} points={points} />
    return <SummaryList points={points} />
  }
  if (report.reportType === 'summary') {
    const value = report.sumField ? number.format(result.sum ?? 0) : formatReportCount(result.total, result.totalCapped)
    return (
      <div className="py-6 text-center">
        <div className="text-xs text-muted-foreground">
          {report.sumField ? fieldName(report.sumField, labels) : 'Počet záznamů'}
        </div>
        <strong className="block break-all text-4xl font-semibold tabular-nums sm:text-5xl">{value}</strong>
      </div>
    )
  }
  const columns = parseColumns(report.columnsJson, result.rows?.[0])
  const rows = result.rows ?? []
  return (
    <div className="overflow-x-auto rounded-md border">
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
                {columns.map((field) => {
                  const definition = labels[field]
                  return (
                    <td
                      key={field}
                      className="max-w-64 truncate px-3 py-2"
                      title={fieldValueText(row[field], definition)}
                    >
                      {definition
                        ? renderValue(definition, row[field], 'list', {
                            entity: report.targetEntity,
                            record: row,
                          })
                        : fieldValueText(row[field])}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="p-4 text-sm text-muted-foreground">Pro tento report nejsou žádné záznamy.</p>
      )}
      <p className="border-t px-3 py-2 text-xs text-muted-foreground">
        Zobrazeno {Math.min(rows.length, 6)} z {formatReportCount(result.total, result.totalCapped, rows.length)}
      </p>
    </div>
  )
}

function SummaryList({ points }: { points: { label: string; value: number }[] }) {
  return (
    <ul className="mt-3 grid gap-2 sm:grid-cols-2">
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

function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Report se nepodařilo načíst.'
}

function readSelection(value: string | null): unknown {
  if (!value) return null
  try {
    return JSON.parse(value) as unknown
  } catch {
    // Older versions stored a single report ID directly instead of a JSON array.
    return value
  }
}
