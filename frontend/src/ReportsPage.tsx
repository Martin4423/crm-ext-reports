import { useMemo, useState } from 'react'
import { BarChart3, Download, Plus, Save, Trash2 } from 'lucide-react'
import {
  useRecordQuery,
  useMeta,
  type DataRecord,
  type EntityDef,
  type FieldDef,
  type FilterNode,
} from '@arnoldcss/sdk'
import ReportChart, { bucketPoints } from './ReportChart'
import { xlsxBlob } from './xlsx'
import {
  removeReport,
  getReportAccess,
  saveReportAccess,
  allReportRows,
  runReport,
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
  accessUserIds: string[]
}

const emptyDraft = (entity = 'Opportunity'): Draft => ({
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
  accessUserIds: [],
})

export default function ReportsPage() {
  const meta = useMeta()
  const entities = useMemo(
    () => Object.values(meta.entities).filter((entity) => !entity.hidden && entity.name !== 'ReportDefinition'),
    [meta.entities],
  )
  const savedQuery = useRecordQuery('ReportDefinition', {
    sort: [{ field: 'name', dir: 'asc' }],
    page: { size: 100, number: 0 },
  })
  const usersQuery = useRecordQuery('User', { sort: [{ field: 'name', dir: 'asc' }], page: { size: 200, number: 0 } })
  const activeUsers = (usersQuery.data?.items ?? []).filter((user) => user.active !== false)
  const savedReports = (savedQuery.data?.items ?? []) as ReportDefinition[]
  const [draft, setDraft] = useState<Draft>(() => emptyDraft(entities[0]?.name))
  const [result, setResult] = useState<ReportRunResult | null>(null)
  const [resultPage, setResultPage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [trendProgress, setTrendProgress] = useState<{ loaded: number; total?: number } | null>(null)
  const [exporting, setExporting] = useState(false)
  const [accessReady, setAccessReady] = useState(true)
  const [error, setError] = useState('')
  const entity = meta.entities[draft.targetEntity]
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
  const selectReport = async (report: ReportDefinition) => {
    setAccessReady(false)
    const storedFilters = parseJson<{ operator?: 'and' | 'or'; filters?: ReportFilter[] }>(report.filtersJson)
    let accessUserIds: string[] = []
    let accessError = ''
    try {
      accessUserIds = (await getReportAccess(report.id)).userIds
    } catch (e) {
      accessError = errorMessage(e)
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
      accessUserIds,
    })
    setResult(null)
    setError(accessError)
    setAccessReady(!accessError)
  }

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
      })
      setDraft((current) => ({ ...current, id: saved.id, version: saved.version }))
      await saveReportAccess(saved.id, draft.accessUserIds)
      await savedQuery.refetch()
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function remove() {
    if (!draft.id || !window.confirm('Opravdu smazat tento report?')) return
    setBusy(true)
    setError('')
    try {
      await removeReport(draft.id)
      setDraft(emptyDraft(entities[0]?.name))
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
                  (name) => [fieldLabel(fields.find((field) => field.name === name)), cellValue(row[name])],
                ),
              ),
            )
          : result?.trend
            ? result.trend.map((point) => ({ Období: point.label, [draft.sumField ? 'Součet' : 'Počet']: point.value }))
            : result?.buckets
              ? result.buckets.map((bucket) => ({
                  Skupina: bucket.name ?? String(bucket.key ?? ''),
                  [draft.sumField ? 'Součet' : 'Počet']: draft.sumField ? (bucket.sum ?? 0) : bucket.count,
                }))
              : result
                ? [{ [draft.sumField ? 'Součet' : 'Počet']: draft.sumField ? (result.sum ?? 0) : (result.total ?? 0) }]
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
        <button
          className="inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
          onClick={() => {
            setDraft(emptyDraft(entities[0]?.name))
            setAccessReady(true)
            setResult(null)
            setError('')
          }}
        >
          <Plus size={16} />
          Nový report
        </button>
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
          <div className="rounded-lg border p-5">
            <h2 className="mb-4 text-lg font-semibold">Nastavení reportu</h2>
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
                      onChange={(e) => updateFilter(set, draft, index, { field: e.target.value, op: 'eq', value: '' })}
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
            <section className="mt-5 rounded-md border p-4" aria-labelledby="report-access-heading">
              <div className="mb-3">
                <h3 id="report-access-heading" className="text-sm font-medium">
                  Přístup k reportu
                </h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  Vybraní uživatelé report uvidí v seznamu a mohou jej použít ve widgetu. Jejich role v CRM dál určují,
                  jaká data report zobrazí.
                </p>
              </div>
              {usersQuery.isLoading ? (
                <p className="text-sm text-muted-foreground">Načítám uživatele…</p>
              ) : activeUsers.length ? (
                <div className="grid max-h-48 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2">
                  {activeUsers.map((user) => (
                    <label
                      key={user.id}
                      className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted/60"
                    >
                      <input
                        type="checkbox"
                        checked={draft.accessUserIds.includes(user.id)}
                        onChange={(event) =>
                          set(
                            'accessUserIds',
                            event.target.checked
                              ? [...draft.accessUserIds, user.id]
                              : draft.accessUserIds.filter((id) => id !== user.id),
                          )
                        }
                      />
                      <span className="min-w-0 truncate">{userDisplayName(user)}</span>
                    </label>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Seznam uživatelů není dostupný.</p>
              )}
            </section>
            {error && (
              <p role="alert" className="mt-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive">
                {error}
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                disabled={busy || !accessReady}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground disabled:opacity-50"
                onClick={() => run(0)}
              >
                <BarChart3 size={16} />
                {busy ? 'Zpracovávám…' : 'Spustit report'}
              </button>
              <button
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-md border px-4 py-2 text-sm disabled:opacity-50"
                onClick={save}
              >
                <Save size={16} />
                {accessReady ? 'Uložit' : 'Načítám přístup…'}
              </button>
              {draft.id && (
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
  const summaryPoints = result.buckets ? bucketPoints(result.buckets, Boolean(draft.sumField)) : (result.trend ?? [])
  const totalOnly = draft.reportType === 'summary' && !result.buckets && !result.trend
  const columns = draft.columns.length ? draft.columns : fields.slice(0, 5).map((field) => field.name)
  return (
    <div className="rounded-lg border p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">Výsledek</h2>
          <p className="text-sm text-muted-foreground">
            {draft.reportType === 'list'
              ? `${result.total ?? rows.length} záznamů · stránka ${page + 1}`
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
              {(draft.sumField ? (result.sum ?? 0) : (result.total ?? 0)).toLocaleString('cs-CZ')}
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
                      <td className="p-2">{bucket.name ?? String(bucket.key ?? '')}</td>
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
                    {columns.map((name) => (
                      <td key={name} className="max-w-72 truncate p-2" title={cellValue(row[name])}>
                        {cellValue(row[name])}
                      </td>
                    ))}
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
              disabled={rows.length < 50 || (result.total !== undefined && (page + 1) * 50 >= result.total)}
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
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => (field && ['integer', 'decimal', 'percent'].includes(field.type) ? Number(item) : item))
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
function cellValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'object') {
    const object = value as Record<string, unknown>
    return String(object.name ?? object.display ?? object.amount ?? object.value ?? JSON.stringify(value))
  }
  return String(value)
}
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Operaci se nepodařilo dokončit.'
}
function downloadCsv(rows: Record<string, unknown>[], name: string) {
  if (!rows.length) return
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  const escape = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`
  const csv = `\uFEFF${[columns.map(escape).join(';'), ...rows.map((row) => columns.map((column) => escape(row[column])).join(';'))].join('\r\n')}`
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
