# Reports module: source review and proposed scope

## Reviewed input

`/home/martin/espocrm/viaNewCRM/podklady-Modulu/viaflow` contains ViaFlow Pack 1.0.0 (PHP >= 8.1; EspoCRM >= 8.2). It includes Advanced Pack report code alongside workflow and BPMN code. This module covers reporting only.

## Report capabilities found in the reference

- Saved report definitions and categories, reusable report filters, and report panels.
- List reports with selected columns, sorting, AND/OR filters, editable run-time criteria, preview, and CSV/XLSX export.
- Summary reports with grouping, count/sum aggregates, and pie, bar, or monthly line charts.
- Joint grid reports combining multiple grid reports over different entity types.
- Dashboard report widgets and report panels on record detail views.
- Access control on saved reports and optional row-level access filtering for result records.
- Scheduled email delivery of report results.
- Report-driven list filters and target-list synchronization.

The supplied pack also contains workflow rules, BPMN processes, workflow logs, assignment rules, and automation services. Those are outside the `crm-ext-reports` boundary.

## ViaCRM adaptation

Implement independently using the ViaCRM extension SDK and core APIs. Use core metadata, record access control, and dashboard widget slots; do not introduce a parallel role system or change `java-crm`. Persist saved report definitions as extension-owned records or tenant-scoped module data after confirming the supported query model.

## Implemented in the initial module slice

- Extension-owned saved report definitions, entity/field selection, and list results.
- AND/OR filters with criteria editable before each run; unsaved criteria changes are not persisted until Save.
- Grouped count/sum summaries, pie and bar charts, and monthly trend lines.
- Dashboard report widget, record detail panel, and CSV/XLSX downloads.
- Data queries use core record APIs and therefore respect the current user's read permissions. Monthly trend lines use paged reads of 200 records until the final page; core aggregate APIs power grouped charts.

## Follow-up candidates

Report categories, scheduled email delivery, cross-report joint grids, and more advanced nested filter groups remain future work.

Formula expressions, target-list synchronization, and workflow/BPMN integrations need separate design decisions; they are not assumed in the initial milestone.
