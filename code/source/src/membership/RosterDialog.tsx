import { useEffect, useRef, type ReactNode } from 'react'

/** 使用原生对话框恢复焦点，定位异常时直接聚焦相关设置。 */
export function RosterDialog({ title, close, children, busy = false }: {
  title: string
  close: () => void
  children: ReactNode
  busy?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    dialog?.querySelector<HTMLElement>('[data-roster-focus]')?.focus()
    return () => dialog?.close()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} className="roster-dialog"
      onCancel={event => { event.preventDefault(); if (!busy) close() }}>
      <header>
        <h2>{title}</h2>
        <button type="button" disabled={busy} className="secondary" onClick={close} aria-label="关闭">×</button>
      </header>
      {children}
    </dialog>
  )
}
