import { useEffect, useRef, useState } from 'react'
import { createModelThumbnailImage } from './modelEvidenceRenderer'
import { forgetModelThumbnail, readModelThumbnail, saveModelThumbnail } from './modelThumbnailCache'

type ThumbnailState = { key: string; image?: string; failed?: boolean }

export function ModelThumbnail({ cacheKey, url, paused = false }: { cacheKey: string; url: string; paused?: boolean }) {
  const host = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const [thumbnail, setThumbnail] = useState<ThumbnailState>({ key: cacheKey })
  const current = thumbnail.key === cacheKey ? thumbnail : undefined

  useEffect(() => {
    if (!host.current) return
    if (typeof IntersectionObserver === 'undefined') { setVisible(true); return }
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), { rootMargin: '32px' })
    observer.observe(host.current)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let active = true
    let idle: number | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const generate = async () => {
      if (!active) return
      try {
        // The renderer shares the existing low-priority queue: one static frame, never a viewer per row.
        const image = await createModelThumbnailImage(url, () => !active)
        if (!active) return
        setThumbnail({ key: cacheKey, image })
        void saveModelThumbnail(cacheKey, image)
      } catch {
        if (active) setThumbnail({ key: cacheKey, failed: true })
      }
    }
    void readModelThumbnail(cacheKey).then(image => {
      if (!active) return
      if (image) { setThumbnail({ key: cacheKey, image }); return }
      if (paused) return
      if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(() => void generate(), { timeout: 1200 })
      else timer = setTimeout(() => void generate(), 120)
    })
    return () => {
      active = false
      if (idle !== undefined) window.cancelIdleCallback(idle)
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [cacheKey, url, visible, paused])

  return <span ref={host} className="model-row-thumbnail" aria-hidden="true" data-thumbnail-state={current?.image ? 'ready' : current?.failed ? 'unavailable' : 'pending'} title={current?.failed ? '缩略图暂不可用，可点击查看模型' : undefined}>
    {current?.image ? <img key={current.image} src={current.image} width={160} height={160} loading="lazy" decoding="async" alt="" onError={() => { void forgetModelThumbnail(cacheKey); setThumbnail({ key: cacheKey, failed: true }) }} /> : <svg viewBox="0 0 32 32" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="m16 3 11 6.5v13L16 29 5 22.5v-13L16 3Z"/><path d="m5 9.5 11 6.4 11-6.4M16 16v13M10.5 6.3l11 6.4"/></svg>}
  </span>
}
