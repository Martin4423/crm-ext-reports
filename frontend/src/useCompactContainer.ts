import { useEffect, useRef, useState } from 'react'

/** Detects the rendered component width so dashboard widgets adapt to their own grid cell. */
export function useCompactContainer<T extends HTMLElement>(breakpoint = 560) {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  const compact = width < breakpoint

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const update = (nextWidth: number) => {
      const next = Math.round(nextWidth)
      setWidth((current) => (current === next ? current : next))
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) update(entry.contentRect.width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [breakpoint])

  return { ref, compact, width }
}
