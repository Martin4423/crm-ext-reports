import { useId } from 'react'
import type { ReportBucket } from './api'

const COLORS = ['#446783', '#6f9c95', '#c49a5b', '#8e81a8', '#c97d72', '#7d9670', '#5b96a4', '#b08b70']
const number = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 })

export type Point = { label: string; value: number }

export default function ReportChart({ type, points }: { type: 'pie' | 'bar' | 'line'; points: Point[] }) {
  if (!points.length)
    return <p className="py-8 text-center text-sm text-muted-foreground">Pro tato kritéria nejsou data.</p>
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
  const slices = points.map((point) => Math.max(point.value, 0))
  const gradient = points
    .map((_, index) => {
      const start = total ? (slices.slice(0, index).reduce((sum, value) => sum + value, 0) / total) * 100 : 0
      const end = total ? start + ((slices[index] ?? 0) / total) * 100 : 0
      return `${COLORS[index % COLORS.length]} ${start}% ${end}%`
    })
    .join(', ')

  return (
    <div className="grid items-center justify-items-center gap-8 py-6 md:grid-cols-[minmax(12rem,16rem)_1fr] md:justify-items-start">
      <div
        className="relative size-48 rounded-full"
        role="img"
        aria-label={`Rozdělení hodnot, celkem ${number.format(total)}`}
        style={{ background: `conic-gradient(${gradient || '#e7eaee 0% 100%'})` }}
      >
        <div className="absolute inset-[18%] grid place-content-center rounded-full bg-background text-center shadow-inner">
          <span className="text-xs text-muted-foreground">Celkem</span>
          <strong className="mt-1 text-xl tabular-nums">{number.format(total)}</strong>
        </div>
      </div>
      <ul className="grid w-full gap-2 sm:grid-cols-2 md:grid-cols-1 xl:grid-cols-2">
        {points.map((point, index) => {
          const share = total ? (Math.max(point.value, 0) / total) * 100 : 0
          return (
            <li
              key={`${point.label}-${index}`}
              className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/50"
              title={point.label}
            >
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: COLORS[index % COLORS.length] }}
              />
              <span className="min-w-0 flex-1 truncate">{point.label}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {share.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })}%
              </span>
              <strong className="w-20 shrink-0 text-right tabular-nums">{number.format(point.value)}</strong>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function BarChart({ points }: { points: Point[] }) {
  const max = Math.max(1, ...points.map((point) => point.value))
  const chartColor = COLORS[0]
  return (
    <div className="grid gap-3 py-5">
      {points.map((point, index) => {
        const width = Math.max(point.value > 0 ? 1 : 0, (point.value / max) * 100)
        return (
          <div
            key={`${point.label}-${index}`}
            className="grid grid-cols-[minmax(6rem,12rem)_minmax(5rem,1fr)_auto] items-center gap-3 text-sm"
          >
            <span className="truncate text-muted-foreground" title={point.label}>
              {point.label}
            </span>
            <div
              className="h-3 overflow-hidden rounded-full bg-muted/80"
              role="meter"
              aria-label={point.label}
              aria-valuemin={0}
              aria-valuemax={max}
              aria-valuenow={point.value}
            >
              <div
                className="h-full rounded-full transition-[width]"
                style={{ width: `${width}%`, backgroundColor: chartColor }}
              />
            </div>
            <strong className="min-w-16 text-right tabular-nums">{number.format(point.value)}</strong>
          </div>
        )
      })}
    </div>
  )
}

function LineChart({ points }: { points: Point[] }) {
  const gradientId = useId().replaceAll(':', '')
  const values = points.map((point) => point.value)
  const min = Math.min(0, ...values)
  const max = Math.max(1, ...values)
  const width = 720
  const height = 280
  const left = 60
  const right = 18
  const top = 18
  const bottom = 46
  const plotHeight = height - top - bottom
  const plotWidth = width - left - right
  const yAt = (value: number) => top + plotHeight - ((value - min) / (max - min || 1)) * plotHeight
  const coords = points.map((point, index) => ({
    x: points.length < 2 ? left + plotWidth / 2 : left + (index / (points.length - 1)) * plotWidth,
    y: yAt(point.value),
    point,
  }))
  const path = coords.map(({ x, y }, index) => `${index ? 'L' : 'M'} ${x} ${y}`).join(' ')
  const firstPoint = coords[0]
  const lastPoint = coords[coords.length - 1]
  const area =
    firstPoint && lastPoint
      ? `${path} L ${lastPoint.x} ${top + plotHeight} L ${firstPoint.x} ${top + plotHeight} Z`
      : ''
  const ticks = Array.from({ length: 5 }, (_, i) => min + ((max - min) * i) / 4)
  const labelStep = Math.max(1, Math.ceil(points.length / 6))

  return (
    <div className="py-4">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Vývoj hodnot v čase"
        className="h-auto max-h-80 w-full overflow-visible"
      >
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={COLORS[0]} stopOpacity=".18" />
            <stop offset="100%" stopColor={COLORS[0]} stopOpacity=".01" />
          </linearGradient>
        </defs>
        {ticks.map((tick, index) => {
          const y = yAt(tick)
          return (
            <g key={index}>
              <line x1={left} x2={width - right} y1={y} y2={y} stroke="currentColor" opacity=".1" />
              <text x={left - 10} y={y + 4} textAnchor="end" fontSize="11" fill="currentColor" opacity=".65">
                {number.format(tick)}
              </text>
            </g>
          )
        })}
        {area && <path d={area} fill={`url(#${gradientId})`} />}
        {path && (
          <path
            d={path}
            fill="none"
            stroke={COLORS[0]}
            strokeWidth="3"
            strokeLinejoin="round"
            strokeLinecap="round"
            vectorEffect="non-scaling-stroke"
          />
        )}
        {coords.map(({ x, y, point }, index) => (
          <g key={`${point.label}-${index}`}>
            <title>{`${point.label}: ${number.format(point.value)}`}</title>
            <circle
              cx={x}
              cy={y}
              r="4"
              fill="var(--background, white)"
              stroke={COLORS[0]}
              strokeWidth="2.5"
              vectorEffect="non-scaling-stroke"
            />
            {(index === 0 || index === coords.length - 1 || index % labelStep === 0) && (
              <text x={x} y={height - 12} textAnchor="middle" fontSize="11" fill="currentColor" opacity=".7">
                {point.label}
              </text>
            )}
          </g>
        ))}
      </svg>
    </div>
  )
}
