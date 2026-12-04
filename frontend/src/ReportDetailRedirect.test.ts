// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { installReportDetailLinkRedirect } from './ReportDetailRedirect'

let removeLinkRedirect: (() => void) | undefined

describe('report detail navigation', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/x/reports')
    removeLinkRedirect = installReportDetailLinkRedirect()
  })

  afterEach(() => {
    removeLinkRedirect?.()
    window.history.replaceState({}, '', '/')
  })

  it('rewrites internal history navigation to the Reports page before the URL changes', () => {
    window.history.pushState({}, '', '/r/ReportDefinition/report-123')

    expect(window.location.pathname).toBe('/x/reports')
    expect(window.location.search).toBe('?reportId=report-123')
  })
})
