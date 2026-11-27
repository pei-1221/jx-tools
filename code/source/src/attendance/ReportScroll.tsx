import { attachMonthlyTableHeader } from './monthlyHeader'
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

/** Horizontal scrolling stays local, vertical scrolling stays on the page.
 * A non-interactive copy keeps column labels readable during page scrolling. */
/** 同步报表滚动位置和辅助滚动控件。 */
export function ReportScroll({
  className,
  children,
}: {
  className: string
  children: ReactNode
}) {
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(/* 将浮动表头与横向滚动位置同步，并响应表格列宽变化。 */ () => {
    const node = scroll.current
    const table = node?.querySelector('table')
    const head = table?.querySelector('thead')
    if (!node || !table || !head) return
    const strip = node.closest('.attendance-stage-2')?.querySelector<HTMLElement>('.review-file-strip')
    if (strip && node.classList.contains('monthly-sessions')) return attachMonthlyTableHeader(node, head, strip)
    const floating = document.createElement('div')
    floating.className = 'report-floating-header'
    floating.setAttribute('aria-hidden', 'true')
    floating.inert = true
    const copy = document.createElement('table')
    const copyHead = head.cloneNode(true) as HTMLTableSectionElement
    copy.append(copyHead)
    floating.append(copy)
    document.body.append(floating)
    /** 根据当前报表尺寸与位置更新滚动状态。 */
    const update = () => {
      const bounds = node.getBoundingClientRect()
      const headerHeight = head.getBoundingClientRect().height
      floating.hidden =
        bounds.top >= 0 || bounds.bottom <= headerHeight || bounds.width === 0
      floating.style.left = bounds.left + 'px'
      floating.style.width = bounds.width + 'px'
      floating.style.height = headerHeight + 'px'
      copy.style.width = table.getBoundingClientRect().width + 'px'
      copy.style.transform = `translateX(${-node.scrollLeft}px)`
      const originals = head.querySelectorAll('th')
      copyHead.querySelectorAll('th').forEach(/* 把原列的实际宽度同步到浮动表头，避免滚动后表头错列。 */ (cell, i) => {
        cell.style.width = originals[i].getBoundingClientRect().width + 'px'
        cell.style.minWidth = cell.style.width
        cell.style.maxWidth = cell.style.width
        // Counter the table translation for the frozen identity columns.
        if (cell.classList.contains('identity')) {
          cell.style.position = 'relative'
          cell.style.transform = `translateX(${node.scrollLeft}px)`
          cell.style.zIndex = '1'
        }
      })
    }
    const resize = new ResizeObserver(update)
    resize.observe(node)
    resize.observe(table)
    node.addEventListener('scroll', update, { passive: true })
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    update()
    return /* 卸载表格时移除滚动与尺寸变化监听。 */ () => {
      resize.disconnect()
      node.removeEventListener('scroll', update)
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
      floating.remove()
    }
  }, [children])
  return (
    <div ref={scroll} className={'table-scroll ' + className}>
      {children}
    </div>
  )
}
