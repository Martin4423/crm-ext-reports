import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Spinner, type DataRecord, type EntityDef } from '@arnoldcss/sdk'
import { getReportPermissions } from './api'

const reportDetailPath = /^\/r\/ReportDefinition\/([^/]+)$/
const enteredThroughReportDetailUrl = reportDetailPath.test(window.location.pathname)

/** Převede odkazy i interní navigace na detail reportu přímo na stránku Reportů. */
export function installReportDetailLinkRedirect() {
  const historyPatchKey = Symbol.for('crm-ext-reports.report-detail-history-patch')
  const historyWithPatch = window.history as History & { [key: symbol]: boolean }
  if (!historyWithPatch[historyPatchKey]) {
    const originalPushState = window.history.pushState
    const originalReplaceState = window.history.replaceState
    const redirectHistoryUrl = (url: string | URL | null | undefined) => {
      if (url == null) return url
      const current = new URL(url.toString(), window.location.href)
      const match = current.origin === window.location.origin ? current.pathname.match(reportDetailPath) : null
      if (!match) return url
      const destination = new URL('/x/reports', window.location.origin)
      destination.searchParams.set('reportId', match[1]!)
      return destination.pathname + destination.search
    }
    window.history.pushState = function (data, unused, url) {
      return originalPushState.call(this, data, unused, redirectHistoryUrl(url))
    }
    window.history.replaceState = function (data, unused, url) {
      return originalReplaceState.call(this, data, unused, redirectHistoryUrl(url))
    }
    historyWithPatch[historyPatchKey] = true
  }

  const redirectClick = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return
    }
    const target = event.target
    if (!(target instanceof Element)) return
    const anchor = target.closest<HTMLAnchorElement>('a[href]')
    if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return

    const current = new URL(anchor.href, window.location.href)
    const match = current.pathname.match(reportDetailPath)
    if (current.origin !== window.location.origin || !match) return

    event.preventDefault()
    event.stopImmediatePropagation()
    const reportId = match[1]!
    const destination = new URL('/x/reports', window.location.origin)
    destination.searchParams.set('reportId', reportId)
    window.location.assign(destination)
  }

  window.addEventListener('click', redirectClick, true)
  return () => window.removeEventListener('click', redirectClick, true)
}

/** Otevření podpůrného záznamu přesměruje do editoru reportů a předvybere daný report. */
export default function ReportDetailRedirect({ entity, record }: { entity: EntityDef; record: DataRecord }) {
  const redirected = useRef(false)
  const permissions = useQuery({
    queryKey: ['report-permissions', record.id],
    queryFn: () => getReportPermissions(record.id),
    enabled: entity.name === 'ReportDefinition' && enteredThroughReportDetailUrl,
    retry: false,
  })

  useEffect(() => {
    if (entity.name !== 'ReportDefinition' || redirected.current) return
    if (enteredThroughReportDetailUrl && permissions.isLoading) return
    if (enteredThroughReportDetailUrl && permissions.data?.canEdit === true) return
    redirected.current = true
    const target = new URL('/x/reports', window.location.origin)
    target.searchParams.set('reportId', record.id)
    window.location.replace(target)
  }, [entity.name, permissions.data?.canEdit, permissions.isLoading, record.id])

  if (
    entity.name !== 'ReportDefinition' ||
    (enteredThroughReportDetailUrl && permissions.data?.canEdit === true)
  ) {
    return null
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-background"
    >
      <Spinner label="Otevírám report…" />
    </div>
  )
}
