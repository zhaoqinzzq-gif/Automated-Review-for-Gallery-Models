import { useEffect, useRef, useState } from 'react'
import { emptyGalleryShortlist, galleryShortlistStorageKey, parseGalleryShortlist, type GalleryShortlist } from './galleryShortlist'

export function useGalleryShortlist() {
  const [initial] = useState(() => {
    try { return { state: parseGalleryShortlist(window.localStorage.getItem(galleryShortlistStorageKey)), error: '' } }
    catch { return { state: emptyGalleryShortlist(), error: '无法读取待选库。请检查浏览器存储权限或已有记录；原记录未被覆盖。' } }
  })
  const [shortlist, setShortlist] = useState(initial.state)
  const [error, setError] = useState(initial.error)
  const current = useRef(shortlist)
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage || (event.key !== galleryShortlistStorageKey && event.key !== null)) return
      try {
        current.current = parseGalleryShortlist(event.newValue)
        setShortlist(current.current)
        setError('')
      } catch { setError('其他窗口的待选库记录无法读取，原记录已保留。') }
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const update = (change: (state: GalleryShortlist) => GalleryShortlist) => {
    try {
      // Read immediately before each write so another tab's additions are preserved.
      const latest = parseGalleryShortlist(window.localStorage.getItem(galleryShortlistStorageKey))
      if (JSON.stringify(latest) !== JSON.stringify(current.current)) {
        current.current = latest
        setShortlist(latest)
        setError('待选库已在其他窗口更新，请查看最新名单后重试。')
        return
      }
      const next = change(latest)
      window.localStorage.setItem(galleryShortlistStorageKey, JSON.stringify(next))
      current.current = next
      setShortlist(next)
      setError('')
    } catch { setError('待选库保存失败，本次操作未生效。请检查浏览器存储权限或可用空间。') }
  }
  return { shortlist, error, update }
}
