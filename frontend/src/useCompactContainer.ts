import { useEffect, useRef, useState } from 'react'

/** Detects the rendered component width so dashboard widgets adapt to their own grid cell. */
export function useCompactContainer<T extends HTMLElement>(breakpoint = 560) {
  const ref = useRef<T>(null)
  const [compact, setCompact] = useState(true)

  useEffect(() => {
    const element = ref.current
    if (!element) return

    const update = (width: number) => {
      const next = width < breakpoint
      setCompact((current) => (current === next ? current : next))
    }
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (entry) update(entry.contentRect.width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [breakpoint])

  return { ref, compact }
}
