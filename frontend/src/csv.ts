/** Escape a value for a semicolon-delimited CSV cell and prevent spreadsheet formulas. */
export function csvCell(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return `"${value}"`
  const raw = String(value ?? '')
  // Spreadsheet applications may treat cells beginning with formula operators as executable.
  const safe = /^[=+@-]/.test(raw.trimStart()) ? `'${raw}` : raw
  return `"${safe.replaceAll('"', '""')}"`
}
