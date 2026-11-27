/** 为排班编辑窗口绑定标题栏拖动，关闭窗口时释放所有监听。 */
export function attachRuleDrag(dialog: HTMLDialogElement) {
  const header = dialog.querySelector('header')
  if (!header) return
  const dragHandle: HTMLElement = header
  const desktop = window.matchMedia('(min-width: 700px)')
  let active: { id: number; dx: number; dy: number } | null = null
  const gutter = 10

  /** 将弹窗完整保留在可视区域，预留十像素可抓取边缘。 */
  function place(x: number, y: number) {
    const rect = dialog.getBoundingClientRect()
    const maxX = Math.max(gutter, document.documentElement.clientWidth - rect.width - gutter)
    const maxY = Math.max(gutter, window.innerHeight - rect.height - gutter)
    dialog.dataset.positioned = 'true'
    dialog.style.left = Math.round(Math.max(gutter, Math.min(x, maxX))) + 'px'
    dialog.style.top = Math.round(Math.max(gutter, Math.min(y, maxY))) + 'px'
  }
  function start(event: PointerEvent) {
    if (!desktop.matches || event.pointerType === 'touch' || !event.isPrimary || event.button !== 0 ||
        !(event.target instanceof Element) || event.target.closest('button, a, input, select, textarea')) return
    const rect = dialog.getBoundingClientRect()
    active = {id: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top}
    dragHandle.setPointerCapture(event.pointerId)
    dragHandle.dataset.dragging = 'true'
    event.preventDefault()
  }
  function move(event: PointerEvent) {
    if (!active || event.pointerId !== active.id) return
    place(event.clientX - active.dx, event.clientY - active.dy)
  }
  function finish(event?: PointerEvent) {
    if (!active || (event && event.pointerId !== active.id)) return
    const id = active.id
    active = null
    delete dragHandle.dataset.dragging
    if (dragHandle.hasPointerCapture(id)) dragHandle.releasePointerCapture(id)
  }
  function resetPosition() {
    delete dialog.dataset.positioned
    dialog.style.removeProperty('left')
    dialog.style.removeProperty('top')
  }
  /** 窄屏恢复居中，窗口或表单高度改变后重新限制边界。 */
  function fit() {
    if (!desktop.matches) {
      finish()
      resetPosition()
    } else if (dialog.dataset.positioned) {
      const rect = dialog.getBoundingClientRect()
      place(rect.left, rect.top)
    }
  }
  dialog.dataset.draggable = 'title'
  dragHandle.addEventListener('pointerdown', start)
  dragHandle.addEventListener('pointermove', move)
  dragHandle.addEventListener('pointerup', finish)
  dragHandle.addEventListener('pointercancel', finish)
  dragHandle.addEventListener('lostpointercapture', finish)
  window.addEventListener('resize', fit)
  const observer = new ResizeObserver(fit)
  observer.observe(dialog)
  return () => {
    finish()
    observer.disconnect()
    resetPosition()
    delete dialog.dataset.draggable
    window.removeEventListener('resize', fit)
    dragHandle.removeEventListener('pointerdown', start)
    dragHandle.removeEventListener('pointermove', move)
    dragHandle.removeEventListener('pointerup', finish)
    dragHandle.removeEventListener('pointercancel', finish)
    dragHandle.removeEventListener('lostpointercapture', finish)
  }
}
