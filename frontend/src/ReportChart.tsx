import { useId, type ReactNode } from 'react'
import type { ReportBucket } from './api'
import { useCompactContainer } from './useCompactContainer'

const COLORS = ['#446783', '#6f9c95', '#c49a5b', '#8e81a8', '#c97d72', '#7d9670', '#5b96a4', '#b08b70']
const number = new Intl.NumberFormat('cs-CZ', { maximumFractionDigits: 1 })

export type Point = { label: string; value: number }

export default function ReportChart({ type, points }: { type: 'pie' | 'bar' | 'line'; points: Point[] }) {
  const { ref, compact } = useCompactContainer<HTMLDivElement>()
  const frame = (children: ReactNode) => (
    <div ref={ref} className="w-full min-w-0" data-chart-layout={compact ? 'compact' : 'wide'}>
      {children}
    </div>
  )

  if (!points.length)
    return frame(<p className="py-8 text-center text-sm text-muted-foreground">Pro tato kritéria nejsou data.</p>)
  if (type === 'pie') return frame(<PieChart points={points} compact={compact} />)
  if (type === 'line') return frame(<LineChart points={points} compact={compact} />)
  return frame(<BarChart points={points} compact={compact} />)
}

export function bucketPoints(buckets: ReportBucket[], hasSum: boolean): Point[] {
  return buckets.map((bucket) => ({
    label: bucket.name ?? String(bucket.key ?? 'Bez hodnoty'),
    value: hasSum ? Number(bucket.sum ?? 0) : bucket.count,
  }))
}

function PieChart({ points, compact }: { points: Point[]; compact: boolean }) {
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
    <div
      className="grid min-w-0 items-center gap-4 py-4 sm:gap-6"
      style={{
        gridTemplateColumns: compact ? 'minmax(0, 1fr)' : 'minmax(12rem, 16rem) minmax(0, 1fr)',
        justifyItems: compact ? 'center' : 'start',
      }}
    >
      <div
        className={`relative rounded-full ${compact ? 'size-40' : 'size-48'}`}
        role="img"
        aria-label={`Rozdělení hodnot, celkem ${number.format(total)}`}
        style={{ background: `conic-gradient(${gradient || '#e7eaee 0% 100%'})` }}
      >
        <div className="absolute inset-[18%] grid place-content-center rounded-full bg-background text-center shadow-inner">
          <span className="text-xs text-muted-foreground">Celkem</span>
          <strong className="mt-1 text-xl tabular-nums">{number.format(total)}</strong>
        </div>
      </div>
      <ul
        className="grid w-full min-w-0 gap-1.5"
        style={{ gridTemplateColumns: compact ? 'minmax(0, 1fr)' : 'repeat(auto-fit, minmax(12rem, 1fr))' }}
      >
        {points.map((point, index) => {
          const share = total ? (Math.max(point.value, 0) / total) * 100 : 0
          return (
            <li
              key={`${point.label}-${index}`}
              className={`flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/50 ${compact ? 'text-xs' : 'text-sm'}`}
              title={point.label}
            >
              <span
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: COLORS[index % COLORS.length] }}
              />
              <span className={`min-w-0 flex-1 ${compact ? 'break-words' : 'truncate'}`}>{point.label}</span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {share.toLocaleString('cs-CZ', { maximumFractionDigits: 1 })}%
              </span>
              <strong className="w-16 shrink-0 text-right tabular-nums sm:w-20">{number.format(point.value)}</strong>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function BarChart({ points, compact }: { points: Point[]; compact: boolean }) {
  const max = Math.max(1, ...points.map((point) => point.value))
  const chartColor = COLORS[0]
  return (
    <div className="grid min-w-0 gap-3 py-4 sm:gap-4">
      {points.map((point, index) => {
        const width = Math.max(point.value > 0 ? 1 : 0, (point.value / max) * 100)
        return (
          <div
            key={`${point.label}-${index}`}
            className={`grid min-w-0 items-center gap-x-3 gap-y-1.5 ${compact ? 'grid-cols-[minmax(0,1fr)_auto] text-xs' : 'grid-cols-[minmax(6rem,12rem)_minmax(5rem,1fr)_auto] gap-y-3 text-sm'}`}
          >
            <span
              className={`text-muted-foreground ${compact ? 'col-span-2 break-words' : 'truncate'}`}
              title={point.label}
            >
              {point.label}
            </span>
            <div
              className={`h-3 min-w-0 overflow-hidden rounded-full bg-muted/80 ${compact ? 'col-span-1' : ''}`}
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
            <strong className="min-w-12 text-right tabular-nums">{number.format(point.value)}</strong>
          </div>
        )
      })}
    </div>
  )
}

function LineChart({ points, compact }: { points: Point[]; compact: boolean }) {
  const gradientId = useId().replaceAll(':', '')
  const values = points.map((point) => point.value)
  const min = Math.min(0, ...values)
  const max = Math.max(1, ...values)
  const width = compact ? 400 : 720
  const height = compact ? 250 : 280
  const left = compact ? 48 : 60
  const right = compact ? 10 : 18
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
  const labelStep = Math.max(1, Math.ceil(points.length / (compact ? 4 : 6)))

  return (
    <div className="min-w-0 py-3 sm:py-4">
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
