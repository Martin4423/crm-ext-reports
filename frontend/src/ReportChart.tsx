import type { ReportBucket } from './api'

const COLORS = ['#2563eb', '#14b8a6', '#f59e0b', '#a855f7', '#ef4444', '#06b6d4', '#84cc16', '#f97316']

export type Point = { label: string; value: number }

export default function ReportChart({ type, points }: { type: 'pie' | 'bar' | 'line'; points: Point[] }) {
  if (!points.length) return <p className="text-sm text-muted-foreground">Pro tato kritéria nejsou data.</p>
  if (type === 'pie') return <PieChart points={points} />
  if (type === 'line') return <LineChart points={points} />
  return <BarChart points={points} />
}

export function bucketPoints(buckets: ReportBucket[], hasSum: boolean): Point[] {
  return buckets.map((bucket) => ({
    label: bucket.name ?? String(bucket.key ?? 'Bez hodnoty'),
    value: hasSum ? Number(bucket.sum ?? 0) : bucket.count,
  }))
}

function PieChart({ points }: { points: Point[] }) {
  const total = points.reduce((sum, point) => sum + Math.max(point.value, 0), 0)
  let cursor = 0
  const gradient = points
    .map((point, index) => {
      const start = cursor
      cursor += total ? (Math.max(point.value, 0) / total) * 100 : 0
      return `${COLORS[index % COLORS.length]} ${start}% ${cursor}%`
    })
    .join(', ')
  return (
    <div className="flex flex-wrap items-center justify-center gap-8 py-4">
      <div
        role="img"
        aria-label="Výsečový graf"
        className="size-48 rounded-full border shadow-sm"
        style={{ background: `conic-gradient(${gradient || '#cbd5e1 0% 100%'})` }}
      />
      <ul className="grid gap-2 text-sm">
        {points.map((point, index) => (
          <li key={`${point.label}-${index}`} className="flex items-center gap-2">
            <span className="size-3 rounded-sm" style={{ backgroundColor: COLORS[index % COLORS.length] }} />
            <span>{point.label}</span>
            <strong className="tabular-nums">{point.value.toLocaleString('cs-CZ')}</strong>
          </li>
        ))}
      </ul>
    </div>
  )
}

function BarChart({ points }: { points: Point[] }) {
  const max = Math.max(1, ...points.map((point) => point.value))
  return (
    <div className="grid gap-3 py-4">
      {points.map((point, index) => (
        <div key={`${point.label}-${index}`} className="grid grid-cols-[minmax(6rem,10rem)_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate" title={point.label}>{point.label}</span>
          <div className="h-5 overflow-hidden rounded bg-muted">
            <div
              className="h-full min-w-0 rounded"
              style={{ width: `${Math.max(point.value > 0 ? 1 : 0, (point.value / max) * 100)}%`, backgroundColor: COLORS[index % COLORS.length] }}
            />
          </div>
          <strong className="tabular-nums">{point.value.toLocaleString('cs-CZ')}</strong>
        </div>
      ))}
    </div>
  )
}

function LineChart({ points }: { points: Point[] }) {
  const values = points.map((point) => point.value)
  const min = Math.min(0, ...values)
  const max = Math.max(1, ...values)
  const width = 620
  const height = 220
  const padX = 28
  const padY = 20
  const coords = points.map((point, index) => {
    const x = points.length < 2 ? width / 2 : padX + (index / (points.length - 1)) * (width - padX * 2)
    const y = height - padY - ((point.value - min) / (max - min || 1)) * (height - padY * 2)
    return { x, y, point }
  })
  const path = coords.map(({ x, y }, index) => `${index ? 'L' : 'M'} ${x} ${y}`).join(' ')
  return (
    <div className="py-4">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Vývojový čárový graf" className="h-56 w-full overflow-visible">
        <path d={`M ${padX} ${height - padY} H ${width - padX}`} stroke="currentColor" opacity=".15" />
        <path d={path} fill="none" stroke="#2563eb" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
        {coords.map(({ x, y, point }, index) => (
          <g key={`${point.label}-${index}`}>
            <circle cx={x} cy={y} r="4" fill="#2563eb" />
            {(index === 0 || index === coords.length - 1 || index % Math.ceil(coords.length / 7) === 0) && (
              <text x={x} y={height - 1} textAnchor="middle" fontSize="10" fill="currentColor">{point.label}</text>
            )}
          </g>
        ))}
      </svg>
    </div>
  )
}
