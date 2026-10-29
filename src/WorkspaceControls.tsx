import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'

export function WorkspaceDialog({ open, title, onClose, children, wide = false }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
    return () => { if (dialog.open) dialog.close(); if (open && previous?.isConnected) previous.focus() }
  }, [open])
  return <dialog ref={ref} className={`workspace-dialog${wide ? ' wide' : ''}`} aria-labelledby={titleId}
    onCancel={event => { event.preventDefault(); closeRef.current() }} onClose={event => { if (open && !event.currentTarget.open) closeRef.current() }}>
    <header><h2 id={titleId}>{title}</h2><button type="button" className="icon-action" aria-label={`关闭${title}`} onClick={onClose}>×</button></header>
    {open ? <div className="workspace-dialog-body">{children}</div> : null}
  </dialog>
}

/** Collapsed reports do not mount 3D previews or stringify large image-bearing reports. */
export function WorkspaceDisclosure({ title, children, className = '' }: { title: string; children: ReactNode; className?: string }) {
  const [open,setOpen] = useState(false)
  return <details className={`workspace-disclosure ${className}`} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{title}</summary>{open ? <div className="workspace-disclosure-body">{children}</div> : null}
  </details>
}

export function WorkspaceMenu({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const outside = (event: PointerEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) ref.current.open = false }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape' && ref.current?.open) { ref.current.open=false; ref.current.querySelector('summary')?.focus() } }
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape)
    return () => { document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape) }
  },[])
  return <details ref={ref} className="workspace-menu"><summary aria-label="更多操作">更多 <span aria-hidden="true">⌄</span></summary>
    <div className="workspace-menu-content" onClick={event => { if ((event.target as HTMLElement).closest('button') && ref.current) ref.current.open=false }}>{children}</div>
  </details>
}
