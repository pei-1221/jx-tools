import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'

/** Horizontal scrolling stays local, vertical scrolling stays on the page.
 * A non-interactive copy keeps column labels readable during page scrolling. */
export function ReportScroll({
  className,
  children,
}: {
  className: string
  children: ReactNode
}) {
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const node = scroll.current
    const table = node?.querySelector('table')
    const head = table?.querySelector('thead')
    if (!node || !table || !head) return
    const floating = document.createElement('div')
    floating.className = 'report-floating-header'
    floating.setAttribute('aria-hidden', 'true')
    floating.inert = true
    const copy = document.createElement('table')
    const copyHead = head.cloneNode(true) as HTMLTableSectionElement
    copy.append(copyHead)
    floating.append(copy)
    document.body.append(floating)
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
      copyHead.querySelectorAll('th').forEach((cell, i) => {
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
    return () => {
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
