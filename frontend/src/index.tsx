import { BarChart3 } from 'lucide-react'
import { defineExtension, lazyComponent } from '@arnoldcss/sdk'
import { EXTENSION } from './api'
import { installEntityReportToolbar } from './EntityReportToolbar'
import ReportDetailRedirect, { installReportDetailLinkRedirect } from './ReportDetailRedirect'

installEntityReportToolbar()
installReportDetailLinkRedirect()

defineExtension(EXTENSION, (x) => {
  x.translations({
    cs: { reports: { nav: 'Reporty', widget: 'Report' } },
    en: { reports: { nav: 'Reports', widget: 'Report' } },
  })
  x.navItem({ key: 'reports', label: 'reports.nav', to: '/x/reports', icon: BarChart3 })
  x.page({ key: 'reports', path: 'reports', Component: lazyComponent(() => import('./ReportsPage')) })
  x.recordBanner({
    key: 'open-report-in-reports',
    entity: 'ReportDefinition',
    Component: ReportDetailRedirect,
  })
  x.dashboardWidget({
    key: 'report',
    label: 'reports.widget',
    icon: BarChart3,
    size: { w: 6, h: 4 },
    defaults: { reportId: '' },
    Component: lazyComponent(() => import('./ReportWidget')),
    Settings: lazyComponent(() =>
      import('./ReportWidget').then((module) => ({ default: module.ReportWidgetSettings })),
    ),
  })
})
