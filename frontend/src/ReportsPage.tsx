import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { BarChart3, ChevronsUpDown, Download, LockKeyhole, Plus, Save, Trash2, X } from 'lucide-react'
import {
  useRecordQuery,
  useMeta,
  useCurrentUser,
  recordName,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  FormRow,
  Button,
  Popover,
  PopoverAnchor,
  PopoverContent,
  Input,
  Spinner,
  optionLabel,
  renderValue,
  canCreate,
  mayDelete,
  mayEdit,
  type DataRecord,
  type EntityDef,
  type FieldDef,
  type FilterNode,
  type LinkValue,
} from '@arnoldcss/sdk'
import ReportChart, { bucketLabel, bucketPoints, fieldValueText, optionKeyFromLabel } from './ReportChart'
import { csvCell } from './csv'
import { xlsxBlob } from './xlsx'
import {
  allRecords,
  formatReportCount,
  reportCountForExport,
  removeReport,
  getReportAccess,
  getReportPermissions,
  saveReportAccess,
  allReportRows,
  runReport,
  REPORT_ENTITY,
  saveReport,
  type ChartType,
  type ReportDefinition,
  type ReportFilter,
  type ReportRunResult,
  type ReportSpec,
} from './api'

type Draft = {
  id?: string
  version?: number
  name: string
  targetEntity: string
  reportType: 'list' | 'summary'
  columns: string[]
  operator: 'and' | 'or'
  filters: ReportFilter[]
  groupBy: string
  sumField: string
  chartType: ChartType
  trendDateField: string
  sortField: string
  sortDirection: 'asc' | 'desc'
  showInEntity: boolean
  owner: LinkValue | null
  assignees: LinkValue[]
  teams: LinkValue[]
}

const emptyDraft = (entity = 'Opportunity', owner: LinkValue | null = null): Draft => ({
  name: '',
  targetEntity: entity,
  reportType: 'list',
  columns: [],
  operator: 'and',
  filters: [],
  groupBy: '',
  sumField: '',
  chartType: 'none',
  trendDateField: '',
  sortField: '',
  sortDirection: 'asc',
  showInEntity: false,
  owner,
  assignees: [],
  teams: [],
})

export default function ReportsPage() {
  const meta = useMeta()
  const currentUser = useCurrentUser()
  const entities = useMemo(
    () => Object.values(meta.entities).filter((entity) => !entity.hidden && entity.name !== 'ReportDefinition'),
    [meta.entities],
  )
  const savedQuery = useQuery({
    queryKey: ['reports', 'definitions'],
    queryFn: () => allRecords(REPORT_ENTITY, { sort: [{ field: 'name', dir: 'asc' }] }),
  })
  const usersQuery = useQuery({
    queryKey: ['reports', 'users'],
    queryFn: () => allRecords('User', { sort: [{ field: 'name', dir: 'asc' }] }),
  })
  const activeUsers = (usersQuery.data ?? []).filter((user) => user.active !== false)
  const savedReports = useMemo(() => (savedQuery.data ?? []) as ReportDefinition[], [savedQuery.data])
  const canCreateReport = canCreate(meta, 'ReportDefinition')
  const canEditReports = mayEdit(meta, 'ReportDefinition')
  const canDeleteReports = mayDelete(meta, 'ReportDefinition')
  const [draft, setDraft] = useState<Draft>(() =>
    emptyDraft(entities[0]?.name, {
      id: currentUser.id,
      name: userDisplayName(currentUser as unknown as DataRecord),
    }),
  )
  const [result, setResult] = useState<ReportRunResult | null>(null)
  const [resultPage, setResultPage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [trendProgress, setTrendProgress] = useState<{ loaded: number; total?: number } | null>(null)
  const [exporting, setExporting] = useState(false)
  const [accessReady, setAccessReady] = useState(true)
  const [selectedReportEditable, setSelectedReportEditable] = useState(false)
  const [error, setError] = useState('')
  const entity = meta.entities[draft.targetEntity]
  const canEditDraft = draft.id ? canEditReports && selectedReportEditable : canCreateReport
  const canRunDraft = !!draft.id || canEditDraft
  const isReadOnlyReport = !!draft.id && !canEditDraft
  const fields = useMemo(
    () => readableFields(entity, meta.permissions[draft.targetEntity]?.fields),
    [entity, meta.permissions, draft.targetEntity],
  )
  const groupFields = fields.filter(
    (field) => ['text', 'select', 'boolean'].includes(field.type) || entity?.links[field.name]?.kind === 'manyToOne',
  )
  const sumFields = fields.filter((field) => ['integer', 'decimal', 'money', 'percent'].includes(field.type))
  const dateFields = fields.filter((field) => ['date', 'dateTime'].includes(field.type))

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }))
  const selectReport = useCallback(
    async (report: ReportDefinition) => {
      setAccessReady(false)
      setSelectedReportEditable(false)
      const storedFilters = parseJson<{ operator?: 'and' | 'or'; filters?: ReportFilter[] }>(report.filtersJson)
      let legacyAccessUserIds: string[] = []
      let accessError = ''
      try {
        const [legacyAccess, reportPermissions] = await Promise.all([
          getReportAccess(report.id),
          getReportPermissions(report.id),
        ])
        legacyAccessUserIds = legacyAccess.userIds
        setSelectedReportEditable(reportPermissions.canEdit)
      } catch (e) {
        accessError = errorMessage(e)
        setSelectedReportEditable(false)
      }
      setDraft({
        id: report.id,
        version: report.version,
        name: report.name,
        targetEntity: report.targetEntity,
        reportType: report.reportType ?? 'list',
        columns: parseJson<string[]>(report.columnsJson) ?? [],
        operator: storedFilters?.operator ?? 'and',
        filters: storedFilters?.filters ?? [],
        groupBy: report.groupBy ?? '',
        sumField: report.sumField ?? '',
        chartType: report.chartType ?? 'none',
        trendDateField: report.trendDateField ?? '',
        sortField: report.sortField ?? '',
        sortDirection: report.sortDirection ?? 'asc',
        showInEntity: report.showInEntity ?? false,
        owner: report.owner ?? null,
        assignees: [
          ...(report.assignees ?? []),
          ...legacyAccessUserIds
            .filter((id) => !report.assignees?.some((user) => user.id === id))
            .map((id) => {
              const user = activeUsers.find((candidate) => candidate.id === id)
              return { id, name: user ? userDisplayName(user) : id }
            }),
        ],
        teams: report.teams ?? [],
      })
      setResult(null)
      setError(accessError)
      setAccessReady(!accessError)
    },
    [activeUsers],
  )

  const reportIdFromUrl = useMemo(() => new URLSearchParams(window.location.search).get('reportId'), [])
  const initialReportOpened = useRef(false)
  useEffect(() => {
    if (!reportIdFromUrl || savedQuery.isLoading || initialReportOpened.current) return
    const report = savedReports.find((item) => item.id === reportIdFromUrl)
    if (!report) return
    const timer = window.setTimeout(() => {
      initialReportOpened.current = true
      void selectReport(report)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [reportIdFromUrl, savedQuery.isLoading, savedReports, selectReport])

  const filter = useMemo(() => toFilter(draft.operator, draft.filters, fields), [draft.operator, draft.filters, fields])
  const spec = (): ReportSpec => ({
    targetEntity: draft.targetEntity,
    reportType: draft.reportType,
    columns: draft.columns,
    filter,
    groupBy: draft.groupBy || undefined,
    sumField: draft.sumField || undefined,
    chartType: draft.chartType,
    trendDateField: draft.trendDateField || undefined,
    sortField: draft.sortField || undefined,
    sortDirection: draft.sortDirection,
  })

  async function run(page = 0) {
    if (!draft.targetEntity) return
    if (draft.filters.some((condition) => condition.op === 'between' && !completeRange(condition.value))) {
      setError('U rozsahu vyplň obě hranice: od i do.')
      return
    }
    if (draft.reportType === 'summary' && draft.chartType === 'line' && !draft.trendDateField) {
      setError('Pro vývojový graf vyber časové pole.')
      return
    }
    if (draft.reportType === 'summary' && ['pie', 'bar'].includes(draft.chartType) && !draft.groupBy) {
      setError('Pro tento souhrn vyber pole pro seskupení.')
      return
    }
    setBusy(true)
    setError('')
    setTrendProgress(null)
    try {
      setResult(await runReport(spec(), page, setTrendProgress))
      setResultPage(page)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
      setTrendProgress(null)
    }
  }

  async function save() {
    if (!canEditDraft) {
      setError('K úpravě tohoto reportu nemáš oprávnění.')
      return
    }
    if (draft.id && !accessReady) {
      setError('Přístup k reportu se nepodařilo načíst. Obnov stránku a zkus to znovu.')
      return
    }
    if (!draft.name.trim()) {
      setError('Zadej název reportu.')
      return
    }
    if (!draft.targetEntity) {
      setError('Vyber entitu.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const saved = await saveReport(draft.id, draft.version, {
        name: draft.name.trim(),
        targetEntity: draft.targetEntity,
        reportType: draft.reportType,
        columnsJson: JSON.stringify(draft.columns),
        filtersJson: JSON.stringify({ operator: draft.operator, filters: draft.filters }),
        groupBy: draft.groupBy || null,
        sumField: draft.sumField || null,
        chartType: draft.chartType,
        trendDateField: draft.trendDateField || null,
        sortField: draft.sortField || null,
        sortDirection: draft.sortDirection,
        showInEntity: draft.showInEntity,
        owner: draft.owner?.id ?? null,
        assignees: draft.assignees.map((user) => user.id),
        teams: draft.teams.map((team) => team.id),
      })
      setDraft((current) => ({ ...current, id: saved.id, version: saved.version }))
      setSelectedReportEditable(true)
      // Starší reporty používaly přímé sdílení; jejich příjemce jsme při načtení převedli na řešitele.
      if (draft.id) await saveReportAccess(saved.id, [])
      await savedQuery.refetch()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!canDeleteReports) return
    if (!draft.id || !window.confirm('Opravdu smazat tento report?')) return
    setBusy(true)
    setError('')
    try {
      await removeReport(draft.id)
      setDraft(
        emptyDraft(entities[0]?.name, {
          id: currentUser.id,
          name: userDisplayName(currentUser as unknown as DataRecord),
        }),
      )
      setSelectedReportEditable(false)
      setResult(null)
      await savedQuery.refetch()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function exportAll(format: 'csv' | 'xlsx') {
    setExporting(true)
    setTrendProgress(null)
    setError('')
    try {
      const currentSpec = spec()
      const rows =
        currentSpec.reportType === 'list'
          ? (await allReportRows(currentSpec, setTrendProgress)).map((row) =>
              Object.fromEntries(
                (currentSpec.columns.length ? currentSpec.columns : fields.slice(0, 5).map((field) => field.name)).map(
                  (name) => {
                    const field = fields.find((item) => item.name === name)
                    return [fieldLabel(field), fieldValueText(row[name], field)]
                  },
                ),
              ),
            )
          : result?.trend
            ? result.trend.map((point) => ({ Období: point.label, [draft.sumField ? 'Součet' : 'Počet']: point.value }))
            : result?.buckets
              ? result.buckets.map((bucket) => ({
                  Skupina: bucketLabel(
                    bucket,
                    fields.find((field) => field.name === draft.groupBy),
                  ),
                  [draft.sumField ? 'Součet' : 'Počet']: draft.sumField ? (bucket.sum ?? 0) : bucket.count,
                }))
              : result
                ? [
                    {
                      [draft.sumField ? 'Součet' : 'Počet']: draft.sumField
                        ? (result.sum ?? 0)
                        : reportCountForExport(result.total, result.totalCapped),
                    },
                  ]
                : []
      if (format === 'csv') downloadCsv(rows, draft.name || 'report')
      else downloadXlsx(rows, draft.name || 'report')
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setExporting(false)
      setTrendProgress(null)
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-5 p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Reporty</h1>
          <p className="text-sm text-muted-foreground">Vytvářej seznamy, souhrny a grafy nad CRM daty.</p>
        </div>
        {canCreateReport && (
          <button
            className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
            onClick={() => {
              setDraft(
                emptyDraft(entities[0]?.name, {
                  id: currentUser.id,
                  name: userDisplayName(currentUser as unknown as DataRecord),
                }),
              )
              setSelectedReportEditable(false)
              setAccessReady(true)
              setResult(null)
              setError('')
            }}
          >
            <Plus size={16} />
            Nový report
          </button>
        )}
      </header>
      <div className="grid gap-5 xl:grid-cols-[17rem_minmax(0,1fr)]">
        <aside className="rounded-lg border p-3">
          <h2 className="mb-2 px-2 text-sm font-semibold">Uložené reporty</h2>
          {savedQuery.isLoading && <p className="p-2 text-sm text-muted-foreground">Načítám…</p>}
          <div className="grid gap-1">
            {savedReports.map((report) => (
              <button
                key={report.id}
                className={`rounded px-2 py-2 text-left text-sm hover:bg-accent ${draft.id === report.id ? 'bg-accent' : ''}`}
                onClick={() => void selectReport(report)}
              >
                {report.name}
              </button>
            ))}
          </div>
          {!savedQuery.isLoading && !savedReports.length && (
            <p className="p-2 text-sm text-muted-foreground">Zatím tu nejsou žádné reporty.</p>
          )}
        </aside>
        <section className="grid min-w-0 gap-5">
          <div
            className={`rounded-lg border p-5 transition-colors ${isReadOnlyReport ? 'border-warning/60 bg-muted/20' : ''}`}
            data-read-only={isReadOnlyReport || undefined}
          >
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Nastavení reportu</h2>
              {accessReady && isReadOnlyReport && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/60 bg-warning/10 px-2.5 py-1 text-xs font-semibold text-foreground">
                  <LockKeyhole size={13} aria-hidden="true" />
                  Jen pro čtení
                </span>
              )}
            </div>
            <fieldset disabled={!canEditDraft} className="contents">
              <div className="grid gap-4 md:grid-cols-2">
                <FormField label="Název">
                  <input
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                    value={draft.name}
                    onChange={(e) => set('name', e.target.value)}
                    placeholder="Např. Obchody podle fáze"
                  />
                </FormField>
                <FormField label="Entita">
                  <select
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                    value={draft.targetEntity}
                    onChange={(e) => {
                      set('targetEntity', e.target.value)
                      set('columns', [])
                      set('groupBy', '')
                      set('sumField', '')
                      set('trendDateField', '')
                      setResult(null)
                    }}
                  >
                    {entities.map((item) => (
                      <option key={item.name} value={item.name}>
                        {label(item.label, item.name)}
                      </option>
                    ))}
                  </select>
                </FormField>
                <FormField label="Typ">
                  <select
                    className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                    value={draft.reportType}
                    onChange={(e) => set('reportType', e.target.value as Draft['reportType'])}
                  >
                    <option value="list">Seznam záznamů</option>
                    <option value="summary">Souhrn</option>
                  </select>
                </FormField>
                {draft.reportType === 'summary' && (
                  <FormField label="Graf">
                    <select
                      className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                      value={draft.chartType}
                      onChange={(e) => set('chartType', e.target.value as ChartType)}
                    >
                      <option value="none">Bez grafu</option>
                      <option value="pie">Výsečový graf</option>
                      <option value="bar">Sloupcový graf</option>
                      <option value="line">Vývojový čárový graf</option>
                    </select>
                  </FormField>
                )}
                {draft.reportType === 'summary' && draft.chartType !== 'line' && (
                  <FormField label={draft.chartType === 'none' ? 'Seskupit podle (volitelné)' : 'Seskupit podle'}>
                    <select
                      className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                      value={draft.groupBy}
                      onChange={(e) => set('groupBy', e.target.value)}
                    >
                      <option value="">
                        {draft.chartType === 'none' ? 'Celkový souhrn bez seskupení' : 'Vyber pole…'}
                      </option>
                      {groupFields.map((field) => (
                        <option key={field.name} value={field.name}>
                          {fieldLabel(field)}
                        </option>
                      ))}
                    </select>
                  </FormField>
                )}
                {draft.reportType === 'summary' && sumFields.length > 0 && (
                  <FormField label="Součet (volitelné)">
                    <select
                      className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                      value={draft.sumField}
                      onChange={(e) => set('sumField', e.target.value)}
                    >
                      <option value="">Počet záznamů</option>
                      {sumFields.map((field) => (
                        <option key={field.name} value={field.name}>
                          {fieldLabel(field)}
                        </option>
                      ))}
                    </select>
                  </FormField>
                )}
                {draft.reportType === 'summary' && draft.chartType === 'line' && (
                  <FormField label="Časové pole">
                    <select
                      className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                      value={draft.trendDateField}
                      onChange={(e) => set('trendDateField', e.target.value)}
                    >
                      <option value="">Vyber datum…</option>
                      {dateFields.map((field) => (
                        <option key={field.name} value={field.name}>
                          {fieldLabel(field)}
                        </option>
                      ))}
                    </select>
                    <small className="text-muted-foreground">Vývoj se seskupuje po měsících.</small>
                  </FormField>
                )}
              </div>
              {draft.reportType === 'list' && (
                <div className="mt-5">
                  <h3 className="mb-2 text-sm font-medium">Sloupce</h3>
                  <div className="grid max-h-40 grid-cols-2 gap-2 overflow-auto rounded-md border p-3 md:grid-cols-3">
                    {fields.map((field) => (
                      <label key={field.name} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={draft.columns.includes(field.name)}
                          onChange={(e) =>
                            set(
                              'columns',
                              e.target.checked
                                ? [...draft.columns, field.name]
                                : draft.columns.filter((name) => name !== field.name),
                            )
                          }
                        />
                        {fieldLabel(field)}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              {draft.reportType === 'list' && (
                <div className="mt-5 grid gap-4 md:grid-cols-2">
                  <FormField label="Seřadit podle">
                    <select
                      className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                      value={draft.sortField}
                      onChange={(event) => set('sortField', event.target.value)}
                    >
                      <option value="">Bez řazení</option>
                      {fields.map((field) => (
                        <option key={field.name} value={field.name}>
                          {fieldLabel(field)}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  {draft.sortField && (
                    <FormField label="Směr řazení">
                      <select
                        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                        value={draft.sortDirection}
                        onChange={(event) => set('sortDirection', event.target.value as Draft['sortDirection'])}
                      >
                        <option value="asc">Vzestupně</option>
                        <option value="desc">Sestupně</option>
                      </select>
                    </FormField>
                  )}
                </div>
              )}
              <label className="mt-5 flex cursor-pointer items-start gap-2 rounded-md border p-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={draft.showInEntity}
                  onChange={(event) => set('showInEntity', event.target.checked)}
                />
                <span>
                  <span className="block font-medium">Zobrazit v seznamu entity</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    Umožní uživatelům vybrat tento report v kompaktním panelu tabulky nebo Kanbanu.
                  </span>
                </span>
              </label>
              <div className="mt-5 rounded-md bg-muted/40 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-medium">Filtry</h3>
                    <p className="text-xs text-muted-foreground">
                      Hodnoty můžeš upravit před každým spuštěním; změny definice uložíš tlačítkem Uložit.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">Splňovat</span>
                    <select
                      className="rounded-md border bg-background px-2 py-1 text-sm"
                      value={draft.operator}
                      onChange={(e) => set('operator', e.target.value as Draft['operator'])}
                    >
                      <option value="and">všechny podmínky</option>
                      <option value="or">alespoň jednu</option>
                    </select>
                    <button
                      className="rounded border px-2 py-1 text-xs"
                      onClick={() =>
                        set('filters', [...draft.filters, { field: fields[0]?.name ?? '', op: 'eq', value: '' }])
                      }
                    >
                      Přidat filtr
                    </button>
                  </div>
                </div>
                {draft.filters.map((condition, index) => {
                  const field = fields.find((item) => item.name === condition.field)
                  return (
                    <div
                      key={index}
                      className={`mb-2 grid gap-2 ${condition.op === 'between' ? 'sm:grid-cols-[minmax(7rem,1fr)_9rem_minmax(5rem,1fr)_minmax(5rem,1fr)_auto]' : 'sm:grid-cols-[1fr_9rem_1fr_auto]'}`}
                    >
                      <select
                        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                        value={condition.field}
                        onChange={(e) =>
                          updateFilter(set, draft, index, { field: e.target.value, op: 'eq', value: '' })
                        }
                      >
                        {fields.map((field) => (
                          <option key={field.name} value={field.name}>
                            {fieldLabel(field)}
                          </option>
                        ))}
                      </select>
                      <select
                        className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                        value={condition.op}
                        onChange={(e) =>
                          updateFilter(set, draft, index, {
                            op: e.target.value,
                            value: e.target.value === 'between' ? { from: '', to: '' } : '',
                          })
                        }
                      >
                        {filterOperators(field).map((op) => (
                          <option key={op} value={op}>
                            {operatorLabel(op)}
                          </option>
                        ))}
                      </select>
                      {condition.op === 'between' ? (
                        <>
                          <input
                            aria-label="Od"
                            type={rangeInputType(field)}
                            step={field?.type === 'integer' ? 1 : 'any'}
                            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                            value={rangeValue(condition.value).from}
                            onChange={(event) =>
                              updateFilter(set, draft, index, {
                                value: { ...rangeValue(condition.value), from: event.target.value },
                              })
                            }
                          />
                          <input
                            aria-label="Do"
                            type={rangeInputType(field)}
                            step={field?.type === 'integer' ? 1 : 'any'}
                            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                            value={rangeValue(condition.value).to}
                            onChange={(event) =>
                              updateFilter(set, draft, index, {
                                value: { ...rangeValue(condition.value), to: event.target.value },
                              })
                            }
                          />
                        </>
                      ) : !['isNull', 'isNotNull'].includes(condition.op) &&
                        (field?.type === 'select' || field?.type === 'multiSelect') ? (
                        condition.op === 'in' ? (
                          <select
                            multiple
                            aria-label="Hodnoty filtru"
                            className="min-h-10 w-full rounded-md border bg-background px-3 py-2 text-sm"
                            value={Array.isArray(condition.value) ? condition.value.map(String) : []}
                            onChange={(event) =>
                              updateFilter(set, draft, index, {
                                value: Array.from(event.target.selectedOptions, (option) => option.value),
                              })
                            }
                          >
                            {field.options?.map((option) => (
                              <option key={option} value={option}>
                                {optionLabel(field, option)}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <select
                            aria-label="Hodnota filtru"
                            className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                            value={String(condition.value ?? '')}
                            onChange={(event) => updateFilter(set, draft, index, { value: event.target.value })}
                          >
                            <option value="">Vyber hodnotu…</option>
                            {field.options?.map((option) => (
                              <option key={option} value={option}>
                                {optionLabel(field, option)}
                              </option>
                            ))}
                          </select>
                        )
                      ) : !['isNull', 'isNotNull'].includes(condition.op) ? (
                        <input
                          className="w-full rounded-md border bg-background px-3 py-2 text-sm"
                          value={
                            Array.isArray(condition.value) ? condition.value.join(', ') : String(condition.value ?? '')
                          }
                          onChange={(e) =>
                            updateFilter(set, draft, index, { value: filterValue(e.target.value, field, condition.op) })
                          }
                          placeholder={condition.op === 'in' ? 'Hodnoty oddělené čárkou' : 'Hodnota'}
                        />
                      ) : null}
                      <button
                        aria-label="Odebrat filtr"
                        className="rounded border px-2"
                        onClick={() =>
                          set(
                            'filters',
                            draft.filters.filter((_, i) => i !== index),
                          )
                        }
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  )
                })}
                {!draft.filters.length && (
                  <p className="text-sm text-muted-foreground">
                    Bez filtru se zahrnou všechny záznamy, ke kterým máš přístup.
                  </p>
                )}
              </div>
              <Card className="mt-5" aria-labelledby="report-assignment-heading">
                <CardHeader>
                  <CardTitle id="report-assignment-heading">Vlastník</CardTitle>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <FormRow label="Vlastník" htmlFor="report-owner">
                    <AssignmentLinkPicker
                      id="report-owner"
                      entity="User"
                      value={draft.owner}
                      onChange={(owner) => set('owner', owner)}
                    />
                  </FormRow>
                  <FormRow label="Řešitelé" htmlFor="report-assignees">
                    <AssignmentMultiPicker
                      id="report-assignees"
                      entity="User"
                      value={draft.assignees}
                      onChange={(assignees) => set('assignees', assignees)}
                    />
                  </FormRow>
                  <FormRow label="Týmy" htmlFor="report-teams">
                    <AssignmentMultiPicker
                      id="report-teams"
                      entity="Team"
                      value={draft.teams}
                      onChange={(teams) => set('teams', teams)}
                    />
                  </FormRow>
                </CardContent>
              </Card>
            </fieldset>
            {error && (
              <p role="alert" className="mt-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              {canRunDraft && (
                <button
                  disabled={busy || !accessReady}
                  className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
                  onClick={() => run(0)}
                >
                  <BarChart3 size={16} />
                  {busy ? 'Zpracovávám…' : 'Spustit report'}
                </button>
              )}
              {canEditDraft && (
                <button
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm disabled:opacity-50"
                  onClick={save}
                >
                  <Save size={16} />
                  {accessReady ? 'Uložit' : 'Načítám přístup…'}
                </button>
              )}
              {draft.id && canDeleteReports && (
                <button
                  disabled={busy || !accessReady}
                  className="inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm text-destructive"
                  onClick={remove}
                >
                  <Trash2 size={16} />
                  Smazat
                </button>
              )}
            </div>
            {trendProgress && (
              <p className="mt-2 text-sm text-muted-foreground">
                Načteno {trendProgress.loaded.toLocaleString('cs-CZ')}
                {trendProgress.total !== undefined ? ` z ${trendProgress.total.toLocaleString('cs-CZ')}` : ''} záznamů
                pro vývojový graf…
              </p>
            )}
          </div>
          {result && (
            <ResultView
              result={result}
              draft={draft}
              fields={fields}
              page={resultPage}
              onPage={run}
              onExport={exportAll}
              exporting={exporting}
            />
          )}
        </section>
      </div>
    </main>
  )
}

function ResultView({
  result,
  draft,
  fields,
  page,
  onPage,
  onExport,
  exporting,
}: {
  result: ReportRunResult
  draft: Draft
  fields: FieldDef[]
  page: number
  onPage: (page: number) => void
  onExport: (format: 'csv' | 'xlsx') => void
  exporting: boolean
}) {
  const rows = result.rows ?? []
  const summaryPoints = result.buckets
    ? bucketPoints(
        result.buckets,
        Boolean(draft.sumField),
        fields.find((field) => field.name === draft.groupBy),
      )
    : (result.trend ?? [])
  const totalOnly = draft.reportType === 'summary' && !result.buckets && !result.trend
  const columns = draft.columns.length ? draft.columns : fields.slice(0, 5).map((field) => field.name)
  return (
    <div className="rounded-lg border p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Výsledek</h2>
          <p className="text-sm text-muted-foreground">
            {draft.reportType === 'list'
              ? `${formatReportCount(result.total, result.totalCapped, rows.length)} záznamů · stránka ${page + 1}`
              : totalOnly
                ? 'Celkový souhrn'
                : `${summaryPoints.length} skupin`}
          </p>
        </div>
        <div className="flex gap-2">
          <button
            disabled={exporting}
            className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm disabled:opacity-50"
            onClick={() => onExport('csv')}
          >
            <Download size={16} />
            CSV
          </button>
          <button
            disabled={exporting}
            className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm disabled:opacity-50"
            onClick={() => onExport('xlsx')}
          >
            <Download size={16} />
            {exporting ? 'Načítám…' : 'Excel'}
          </button>
        </div>
      </div>
      {draft.reportType === 'summary' && draft.chartType !== 'none' && (
        <div className="mb-5">
          <ReportChart type={draft.chartType === 'line' ? 'line' : draft.chartType} points={summaryPoints} />
        </div>
      )}
      {totalOnly ? (
        <div className="rounded-lg bg-muted/40 p-5">
          <div>
            <p className="text-sm text-muted-foreground">{draft.sumField ? 'Celkový součet' : 'Počet záznamů'}</p>
            <strong className="mt-1 block text-3xl tabular-nums">
              {draft.sumField
                ? (result.sum ?? 0).toLocaleString('cs-CZ')
                : formatReportCount(result.total, result.totalCapped)}
            </strong>
          </div>
        </div>
      ) : draft.reportType === 'summary' ? (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b text-left">
                <th className="p-2">{result.trend ? 'Období' : 'Skupina'}</th>
                <th className="p-2 text-right">
                  {result.trend ? (draft.sumField ? 'Součet' : 'Počet') : draft.sumField ? 'Součet' : 'Počet'}
                </th>
              </tr>
            </thead>
            <tbody>
              {result.trend
                ? result.trend.map((point, index) => (
                    <tr key={index} className="border-b last:border-0">
                      <td className="p-2">{point.label}</td>
                      <td className="p-2 text-right tabular-nums">{point.value.toLocaleString('cs-CZ')}</td>
                    </tr>
                  ))
                : (result.buckets ?? []).map((bucket, index) => (
                    <tr key={index} className="border-b last:border-0">
                      <td className="p-2">
                        {bucketLabel(
                          bucket,
                          fields.find((field) => field.name === draft.groupBy),
                        )}
                      </td>
                      <td className="p-2 text-right tabular-nums">
                        {draft.sumField
                          ? Number(bucket.sum ?? 0).toLocaleString('cs-CZ')
                          : bucket.count.toLocaleString('cs-CZ')}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left">
                  {columns.map((name) => (
                    <th key={name} className="p-2">
                      {fieldLabel(fields.find((field) => field.name === name))}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id} className="border-b last:border-0">
                    {columns.map((name) => {
                      const field = fields.find((item) => item.name === name)
                      return (
                        <td key={name} className="max-w-72 truncate p-2" title={fieldValueText(row[name], field)}>
                          {field
                            ? renderValue(field, row[name], 'list', {
                                entity: draft.targetEntity,
                                record: row,
                              })
                            : fieldValueText(row[name])}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button
              className="rounded border px-3 py-1 text-sm disabled:opacity-50"
              disabled={page === 0}
              onClick={() => onPage(page - 1)}
            >
              Předchozí
            </button>
            <button
              className="rounded border px-3 py-1 text-sm disabled:opacity-50"
              disabled={
                rows.length < 50 ||
                (!result.totalCapped && result.total !== undefined && (page + 1) * 50 >= result.total)
              }
              onClick={() => onPage(page + 1)}
            >
              Další
            </button>
          </div>
        </>
      )}
    </div>
  )
}

function FormField({ label: title, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5 text-sm">
      <span className="font-medium">{title}</span>
      {children}
    </label>
  )
}
function readableFields(entity: EntityDef | undefined, permissions: Record<string, { read: boolean }> | undefined) {
  return entity
    ? Object.values(entity.fields).filter((field) => !field.hidden && (permissions?.[field.name]?.read ?? true))
    : []
}

function AssignmentSearch({
  entity,
  exclude = [],
  onSelect,
}: {
  entity: string
  exclude?: string[]
  onSelect: (value: LinkValue) => void
}) {
  const meta = useMeta()
  const definition = meta.entities[entity]
  const [query, setQuery] = useState('')
  const { data, isFetching } = useRecordQuery(entity, {
    q: query || undefined,
    page: { size: 10, number: 0 },
  })
  const items = (data?.items ?? []).filter((item) => !exclude.includes(item.id))

  return (
    <div className="flex flex-col gap-1">
      <Input
        role="combobox"
        aria-expanded="true"
        aria-autocomplete="list"
        aria-label={`Hledat ${definition?.labelPlural?.cs ?? 'záznam'}`}
        value={query}
        placeholder="Hledat…"
        onChange={(event) => setQuery(event.target.value)}
      />
      <ul role="listbox" className="max-h-60 overflow-y-auto">
        {items.map((item) => (
          <li
            key={item.id}
            role="option"
            aria-selected="false"
            className="cursor-pointer rounded-sm px-2 py-1.5 text-sm hover:bg-accent/60"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              if (!definition) return
              onSelect({ id: item.id, name: recordName(definition, item) || item.id })
            }}
          >
            {definition ? recordName(definition, item) || item.id : item.id}
          </li>
        ))}
        {isFetching && items.length === 0 && (
          <li className="px-2 py-1.5">
            <Spinner />
          </li>
        )}
        {!isFetching && items.length === 0 && (
          <li className="px-2 py-1.5 text-sm text-muted-foreground">Žádné výsledky</li>
        )}
      </ul>
    </div>
  )
}

function AssignmentLinkPicker({
  id,
  entity,
  value,
  onChange,
}: {
  id: string
  entity: string
  value: LinkValue | null
  onChange: (value: LinkValue | null) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className="flex w-full min-w-0 items-center gap-1">
          <Button
            id={id}
            variant="outline"
            className="w-full min-w-0 justify-between font-normal"
            aria-haspopup="listbox"
            onClick={() => setOpen((current) => !current)}
          >
            <span className={`truncate ${value ? '' : 'text-muted-foreground'}`}>
              {value?.name ?? value?.id ?? 'Vybrat'}
            </span>
            <ChevronsUpDown className="opacity-50" />
          </Button>
          {value && (
            <Button variant="ghost" size="icon" aria-label="Odebrat vlastníka" onClick={() => onChange(null)}>
              <X />
            </Button>
          )}
        </div>
      </PopoverAnchor>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] min-w-64">
        <AssignmentSearch
          entity={entity}
          onSelect={(selected) => {
            onChange(selected)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

function AssignmentMultiPicker({
  id,
  entity,
  value,
  onChange,
}: {
  id: string
  entity: string
  value: LinkValue[]
  onChange: (value: LinkValue[]) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {value.map((item) => (
        <span key={item.id} className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-1 text-xs">
          {item.name ?? item.id}
          <button
            type="button"
            className="cursor-pointer rounded-sm opacity-60 hover:opacity-100"
            aria-label={`Odebrat ${item.name ?? ''}`}
            onClick={() => onChange(value.filter((current) => current.id !== item.id))}
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverAnchor asChild>
          <Button id={id} variant="outline" size="sm" onClick={() => setOpen((current) => !current)}>
            <Plus /> Přidat
          </Button>
        </PopoverAnchor>
        <PopoverContent className="w-72">
          <AssignmentSearch
            entity={entity}
            exclude={value.map((item) => item.id)}
            onSelect={(selected) => {
              onChange([...value, selected])
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
    </div>
  )
}

function fieldLabel(field?: FieldDef) {
  if (!field) return ''
  const czech = field.label?.cs?.trim()
  if (czech) return czech
  const english = field.label?.en?.trim()
  if (english) return english
  return field.name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replaceAll('_', ' ')
    .replace(/^./, (letter) => letter.toLocaleUpperCase('cs-CZ'))
}
function label(value: { cs?: string; en?: string }, fallback: string) {
  return value.cs ?? value.en ?? fallback
}
function userDisplayName(user: DataRecord) {
  if (user.name && typeof user.name === 'object') {
    const name = user.name as { first?: string; last?: string }
    const fullName = [name.first, name.last].filter(Boolean).join(' ')
    if (fullName) return fullName
  }
  return String(user.name ?? user.userName ?? user.email ?? 'Uživatel')
}
function parseJson<T>(value: unknown): T | undefined {
  if (typeof value !== 'string' || !value) return undefined
  try {
    return JSON.parse(value) as T
  } catch {
    return undefined
  }
}
function toFilter(operator: 'and' | 'or', filters: ReportFilter[], fields: FieldDef[]): FilterNode | undefined {
  const conditions = filters
    .filter(
      (condition) => condition.field && condition.op && (condition.op !== 'between' || completeRange(condition.value)),
    )
    .map((condition) => {
      const field = fields.find((item) => item.name === condition.field)
      if (condition.op === 'between') {
        const range = rangeValue(condition.value)
        return {
          field: condition.field,
          op: condition.op,
          value: [rangePart(range.from, field), rangePart(range.to, field)],
        }
      }
      return {
        field: condition.field,
        op: condition.op,
        ...(condition.op === 'isNull' || condition.op === 'isNotNull' ? {} : { value: condition.value }),
      }
    })
  if (!conditions.length) return undefined
  return operator === 'and' ? { and: conditions } : { or: conditions }
}
function updateFilter(
  set: <K extends keyof Draft>(key: K, value: Draft[K]) => void,
  draft: Draft,
  index: number,
  patch: Partial<ReportFilter>,
) {
  set(
    'filters',
    draft.filters.map((condition, i) => (i === index ? { ...condition, ...patch } : condition)),
  )
}
function filterOperators(field?: FieldDef) {
  if (!field) return ['eq', 'ne', 'isNull', 'isNotNull']
  const result = ['eq', 'ne', 'in', 'isNull', 'isNotNull']
  if (['text', 'longText'].includes(field.type)) result.push('contains')
  if (['integer', 'decimal', 'money', 'percent', 'date', 'dateTime'].includes(field.type))
    result.push('gt', 'gte', 'lt', 'lte')
  if (['integer', 'decimal', 'money', 'percent', 'date', 'dateTime'].includes(field.type)) result.push('between')
  return result
}
function filterValue(value: string, field?: FieldDef, op?: string) {
  if (op === 'in')
    return value
      .split(',')
      .map((item) => optionKeyFromLabel(item, field))
      .filter(Boolean)
      .map((item) => (field && ['integer', 'decimal', 'percent'].includes(field.type) ? Number(item) : item))
  if (field?.type === 'select' || field?.type === 'multiSelect') return optionKeyFromLabel(value, field)
  if (field && ['integer', 'decimal', 'percent'].includes(field.type) && value !== '') return Number(value)
  return value
}
function rangeValue(value: unknown): { from: string; to: string } {
  if (Array.isArray(value)) return { from: String(value[0] ?? ''), to: String(value[1] ?? '') }
  if (value && typeof value === 'object') {
    const range = value as { from?: unknown; to?: unknown }
    return { from: String(range.from ?? ''), to: String(range.to ?? '') }
  }
  return { from: '', to: '' }
}
function completeRange(value: unknown) {
  const range = rangeValue(value)
  return Boolean(range.from && range.to)
}
function rangeInputType(field?: FieldDef) {
  if (field?.type === 'date') return 'date'
  if (field?.type === 'dateTime') return 'datetime-local'
  return 'number'
}
function rangePart(value: string, field?: FieldDef): string | number {
  if (field?.type === 'dateTime') return new Date(value).toISOString()
  if (['integer', 'decimal', 'money', 'percent'].includes(field?.type ?? '')) return Number(value)
  return value
}
function operatorLabel(op: string) {
  return (
    (
      {
        eq: 'je',
        ne: 'není',
        contains: 'obsahuje',
        gt: 'větší než',
        gte: 'alespoň',
        lt: 'menší než',
        lte: 'nejvýše',
        in: 'je v seznamu',
        between: 'v rozsahu od–do',
        isNull: 'je prázdné',
        isNotNull: 'není prázdné',
      } as Record<string, string>
    )[op] ?? op
  )
}
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Operaci se nepodařilo dokončit.'
}
function downloadCsv(rows: Record<string, unknown>[], name: string) {
  if (!rows.length) return
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  const csv = `\uFEFF${[columns.map(csvCell).join(';'), ...rows.map((row) => columns.map((column) => csvCell(row[column])).join(';'))].join('\r\n')}`
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${name.replace(/[^\p{L}\p{N}-]+/gu, '-').toLowerCase()}.csv`
  anchor.click()
  URL.revokeObjectURL(url)
}
function downloadXlsx(rows: Record<string, unknown>[], name: string) {
  if (!rows.length) return
  const link = document.createElement('a')
  const url = URL.createObjectURL(xlsxBlob(rows, name))
  link.href = url
  link.download = `${name.replace(/[^\p{L}\p{N}-]+/gu, '-').toLowerCase()}.xlsx`
  link.click()
  URL.revokeObjectURL(url)
}
