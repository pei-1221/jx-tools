import { createPortal } from 'react-dom'
import { useEffect, useRef, type ReactNode } from 'react'

/** 使用原生对话框恢复焦点，定位异常时直接聚焦相关设置。 */
export function RosterDialog({ title, close, children, className, busy = false }: {
  title: string
  close: () => void
  children: ReactNode
  className?: string
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])
  const focused = useRef(false)
  useEffect(() => {
    const target = ref.current?.querySelector<HTMLElement>('[data-roster-focus]')
    if (!busy && !focused.current && target) {
      target.focus()
      focused.current = document.activeElement === target
    }
  }, [busy])
  return createPortal(<div className="ar-page roster-overlay">
    <dialog ref={ref} aria-label={title} className={['roster-dialog', className].filter(Boolean).join(' ')}
      onCancel={event => { event.preventDefault(); if (!busy) close() }}>
      <header>
        <h2>{title}</h2>
        <button type="button" disabled={busy} className="secondary" onClick={close} aria-label="关闭">×</button>
      </header>
      {children}
    </dialog>
  </div>, document.body)
}
