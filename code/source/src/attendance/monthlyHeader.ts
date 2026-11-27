/** 页面纵向滚动时，在文件栏下方显示同一份月表表头。原列坐标包含横向滚动与固定身份列。 */
export function attachMonthlyTableHeader(frame: HTMLElement, head: HTMLTableSectionElement, strip: HTMLElement) {
  const table = head.closest('table')!
  const floating = document.createElement('div')
  floating.className = 'report-floating-header monthly-pinned'
  floating.setAttribute('aria-hidden', 'true')
  floating.hidden = true
  const originals = Array.from(head.rows[0].cells)
  const copies = originals.map(cell => {
    const copy = document.createElement('div')
    copy.className = cell.classList.contains('identity') ? 'pinned-day pinned-identity' : 'pinned-day'
    for (const child of cell.childNodes) copy.appendChild(child.cloneNode(true))
    const style = getComputedStyle(cell)
    Object.assign(copy.style, { fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight, color: style.color })
    floating.append(copy)
    return copy
  })
  document.body.append(floating)
  let raf = 0
  function update() {
    raf = 0
    const box = frame.getBoundingClientRect(), row = head.getBoundingClientRect()
    const top = strip.getBoundingClientRect().bottom, end = table.getBoundingClientRect().bottom
    floating.hidden = row.top >= top || end <= top || !box.width || !row.height
    if (floating.hidden) return
    const x = box.left + frame.clientLeft
    const cells = originals.map(cell => cell.getBoundingClientRect())
    Object.assign(floating.style, { left: x + 'px', top: Math.min(top, end - row.height) + 'px', width: frame.clientWidth + 'px', height: row.height + 'px' })
    cells.forEach((r, index) => {
      copies[index].style.left = (r.left - x) + 'px'
      copies[index].style.width = r.width + 'px'
    })
  }
  function queue() { if (!raf) raf = requestAnimationFrame(update) }
  function wheel(event: WheelEvent) {
    if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
      frame.scrollLeft += event.deltaX || event.deltaY
      event.preventDefault()
    }
  }
  const resize = new ResizeObserver(queue)
  for (const node of [strip, frame, table, head]) resize.observe(node)
  document.addEventListener('scroll', queue, { capture:true, passive:true })
  window.addEventListener('resize', queue)
  floating.addEventListener('wheel', wheel, { passive:false })
  update()
  return () => {
    resize.disconnect()
    cancelAnimationFrame(raf)
    document.removeEventListener('scroll', queue, true)
    window.removeEventListener('resize', queue)
    floating.removeEventListener('wheel', wheel)
    floating.remove()
  }
}
