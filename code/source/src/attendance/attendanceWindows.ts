type WindowPosition = { x: number; y: number }
const openAttendanceWindows = [
  'dialog[open]',
  '.attendance-tour-layer:not(.cleaning-tour) .attendance-tour-card',
  '.project-controls.review-project-open',
  '.review-symbol-settings[open] .review-symbol-popup',
].join(',')
const titleHandles = 'header,.attendance-tour-top,.jx-account-heading,.review-symbol-popup>h3,.attendance-help-zoom-toolbar'
let cancelPendingConfirmation: (() => void) | undefined

/** 考勤确认框通过原生 dialog 管理焦点。Esc、关闭工具和再次请求都按取消处理。 */
export function confirmAttendanceAction(message: string, title: string, action: string): Promise<boolean> {
  if (cancelPendingConfirmation) return Promise.resolve(false)
  return new Promise(resolve => {
    const dialog = document.createElement('dialog')
    dialog.className = 'attendance-action-confirm'
    dialog.setAttribute('aria-label', title)
    const header = document.createElement('header')
    const heading = document.createElement('h2')
    heading.textContent = title
    header.append(heading)
    const body = document.createElement('p')
    body.textContent = message
    const footer = document.createElement('div')
    footer.className = 'actions'
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.className = 'secondary'
    cancel.textContent = '取消'
    const accept = document.createElement('button')
    accept.type = 'button'
    accept.textContent = action
    footer.append(cancel, accept)
    dialog.append(header, body, footer)
    document.body.append(dialog)
    function finish(accepted: boolean) {
      cancelPendingConfirmation = undefined
      dialog.close()
      dialog.remove()
      resolve(accepted)
    }
    cancelPendingConfirmation = () => finish(false)
    dialog.oncancel = event => { event.preventDefault(); finish(false) }
    cancel.onclick = () => finish(false)
    accept.onclick = () => finish(true)
    dialog.showModal()
    cancel.focus({ preventScroll: true })
  })
}

/** 只在考勤工具打开期间绑定弹窗；同一组内每一层分别保留自己的位置。 */
export function installAttendanceWindows() {
  const desktop = window.matchMedia('(min-width: 700px)')
  const attached = new Map<HTMLElement, () => void>()
  const positions = new Map<string, WindowPosition>()
  let pendingFrame = 0

  function attach(panel: HTMLElement) {
    const name = panel.getAttribute('aria-label') || panel.getAttribute('aria-labelledby') || panel.className
    let pointer: { id: number; handle: HTMLElement; dx: number; dy: number } | undefined
    panel.dataset.attendanceWindow = ''
    function position(x: number, y: number) {
      const box = panel.getBoundingClientRect()
      const left = Math.max(8, Math.min(x, document.documentElement.clientWidth - box.width - 8))
      const top = Math.max(8, Math.min(y, window.innerHeight - box.height - 8))
      panel.style.setProperty('--attendance-x', left + 'px')
      panel.style.setProperty('--attendance-y', top + 'px')
      panel.dataset.attendanceMoved = ''
      positions.set(name, { x: left, y: top })
    }
    function end(event?: PointerEvent) {
      if (!pointer || (event && event.pointerId !== pointer.id)) return
      const { id, handle } = pointer
      pointer = undefined
      delete panel.dataset.attendanceDragging
      if (handle.hasPointerCapture(id)) handle.releasePointerCapture(id)
    }
    function reset() {
      end()
      delete panel.dataset.attendanceMoved
      panel.style.removeProperty('--attendance-x')
      panel.style.removeProperty('--attendance-y')
    }
    function start(event: PointerEvent) {
      if (!desktop.matches || !event.isPrimary || event.pointerType === 'touch' || event.button !== 0) return
      const target = event.target
      if (!(target instanceof Element) || target.closest('button,a,input,select,textarea,summary,[contenteditable=true]')) return
      const handle = target.closest<HTMLElement>(titleHandles)
      if (!handle || handle.closest(openAttendanceWindows) !== panel) return
      const rect = panel.getBoundingClientRect()
      pointer = { id: event.pointerId, handle, dx: event.clientX - rect.left, dy: event.clientY - rect.top }
      handle.setPointerCapture(event.pointerId)
      panel.dataset.attendanceDragging = ''
      event.preventDefault()
    }
    function move(event: PointerEvent) {
      if (pointer && event.pointerId === pointer.id) position(event.clientX - pointer.dx, event.clientY - pointer.dy)
    }
    function fit() {
      if (!desktop.matches) { positions.delete(name); reset(); return }
      const saved = positions.get(name)
      if (saved) position(saved.x, saved.y)
    }
    const observer = new ResizeObserver(fit)
    observer.observe(panel)
    window.addEventListener('resize', fit)
    panel.addEventListener('pointerdown', start, true)
    panel.addEventListener('pointermove', move, true)
    panel.addEventListener('pointerup', end, true)
    panel.addEventListener('pointercancel', end, true)
    panel.addEventListener('lostpointercapture', end, true)
    fit()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', fit)
      panel.removeEventListener('pointerdown', start, true)
      panel.removeEventListener('pointermove', move, true)
      panel.removeEventListener('pointerup', end, true)
      panel.removeEventListener('pointercancel', end, true)
      panel.removeEventListener('lostpointercapture', end, true)
      reset()
      delete panel.dataset.attendanceWindow
    }
  }

  function sync() {
    pendingFrame = 0
    const open = new Set(document.querySelectorAll<HTMLElement>(openAttendanceWindows))
    for (const [panel, detach] of attached) {
      if (!open.has(panel)) { detach(); attached.delete(panel) }
    }
    for (const panel of open) {
      if (!attached.has(panel)) attached.set(panel, attach(panel))
    }
    if (!open.size || !desktop.matches) positions.clear()
  }
  function schedule() { if (!pendingFrame) pendingFrame = requestAnimationFrame(sync) }
  const observer = new MutationObserver(schedule)
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'role'] })
  sync()
  return () => {
    observer.disconnect()
    cancelAnimationFrame(pendingFrame)
    cancelPendingConfirmation?.()
    for (const detach of attached.values()) detach()
    positions.clear()
  }
}
