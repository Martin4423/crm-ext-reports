import { BarChart3 } from 'lucide-react'
import { defineExtension, lazyComponent } from '@arnoldcss/sdk'
import { EXTENSION } from './api'

defineExtension(EXTENSION, (x) => {
  x.translations({
    cs: { reports: { nav: 'Reporty', widget: 'Report', panel: 'Reporty' } },
    en: { reports: { nav: 'Reports', widget: 'Report', panel: 'Reports' } },
  })
  x.navItem({ key: 'reports', label: 'reports.nav', to: '/x/reports', icon: BarChart3 })
  x.page({ key: 'reports', path: 'reports', Component: lazyComponent(() => import('./ReportsPage')) })
  x.dashboardWidget({
    key: 'report',
    label: 'reports.widget',
    icon: BarChart3,
    size: { w: 6, h: 4 },
    defaults: { reportId: '' },
    Component: lazyComponent(() => import('./ReportWidget')),
    Settings: lazyComponent(() => import('./ReportWidget').then((module) => ({ default: module.ReportWidgetSettings }))),
  })
  x.detailPanel({
    key: 'context',
    entity: '*',
    position: 'main',
    Component: lazyComponent(() => import('./ReportContextPanel')),
  })
})
