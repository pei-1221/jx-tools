import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { attendanceTours, readTourMemory, tourStorageKey } from './tour-steps'
import type { TourMemory, TourPage, TourStep } from './tour-steps'
import './attendance-tour.css'

let sessionMemory: TourMemory | undefined
export function reopenAttendanceTour() {
  window.dispatchEvent(new Event('jx-attendance-tour'))
}
function visible(selector: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(selector)].find(node =>
    node.getClientRects().length > 0 && !node.closest('[hidden]') && getComputedStyle(node).visibility !== 'hidden')
}
function currentPage(): TourPage | undefined {
  if (document.querySelector('.attendance-help[open]')) return undefined
  const modal = document.querySelector('dialog[open]')
  if (modal && !modal.matches('.hours-drawer')) return undefined
  if (modal) return visible('.records-panel') ? 'record' : 'detail'
  if (visible('.review-project-open, [role="dialog"]:not(.attendance-tour-card)')) return undefined
  if (visible('.project-import-zone')) return 'entry'
  if (visible('.attendance-stage-0')) return 'import'
  if (visible('.attendance-stage-1')) return 'rules'
  if (visible('.attendance-stage-3')) return 'export'
  if (visible('.attendance-stage-2 .attendance-table-card')) {
    if (visible('.bulk-review')) return 'bulkPreview'
    if (visible('#attendance-bulk-panel')) return 'bulk'
    if (visible('.days-summary-scroll')) return 'days'
    if (visible('.hours-summary-scroll')) return 'hours'
    return 'review'
  }
}
type ActiveTour = { page: TourPage; steps: TourStep[]; index: number }
export function AttendanceTour({ ready, existing }: { ready: boolean; existing: boolean }) {
  const [active, setActive] = useState<ActiveTour>()
  const memory = useRef<TourMemory | undefined>(undefined)
  const previousPage = useRef<TourPage | undefined>(undefined)
  const replay = useRef(false)
  const { search } = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    if (!ready) return
    if (!memory.current) {
      let raw: string | null = null
      let legacy = existing
      try {
        raw = localStorage.getItem(tourStorageKey)
        legacy ||= localStorage.getItem('jx:guide:v1:attendance') === 'seen'
      } catch { /* Session preference remains available without storage. */ }
      memory.current = sessionMemory ?? readTourMemory(raw, legacy)
      sessionMemory = memory.current
    }
    function save() {
      sessionMemory = memory.current
      try { localStorage.setItem(tourStorageKey, JSON.stringify(memory.current)) } catch { /* Never block work. */ }
    }
    save()
    let frame = 0
    function sync() {
      frame = 0
      const page = currentPage()
      if (page === previousPage.current && !replay.current) {
        if (page) setActive(previous => {
          if (!previous) return previous
          const steps = attendanceTours[page].filter(s => visible(s.target))
          if (steps.map(s => s.title).join('|') === previous.steps.map(s => s.title).join('|')) return previous
          if (!steps.length) return undefined
          const index = steps.findIndex(s => s.title === previous.steps[previous.index].title)
          return { page, steps, index: index < 0 ? Math.min(previous.index, steps.length - 1) : index }
        })
        return
      }
      previousPage.current = page
      if (!page) { setActive(undefined); return }
      const manual = replay.current
      replay.current = false
      const state = memory.current!
      if (!manual && (state.legacy || state.seen.includes(page))) { setActive(undefined); return }
      const steps = attendanceTours[page].filter(s => visible(s.target))
      if (!steps.length) { setActive(undefined); return }
      if (!state.seen.includes(page)) state.seen.push(page)
      save()
      setActive({ page, steps, index: 0 })
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync) }
    const restart = () => { replay.current = true; schedule() }
    const observer = new MutationObserver(schedule)
    observer.observe(document.querySelector('.app-frame') ?? document.body, {
      subtree: true, childList: true, attributes: true,
      attributeFilter: ['class', 'open', 'hidden', 'aria-selected'],
    })
    window.addEventListener('jx-attendance-tour', restart)
    if (new URLSearchParams(search).get('guide') === 'attendance') {
      replay.current = true
      void navigate('/attendance', { replace: true })
    }
    schedule()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('jx-attendance-tour', restart)
    }
  }, [ready, existing, search, navigate])
  return active && <TourOverlay key={active.page} tour={active}
    onIndex={index => setActive({ ...active, index })} onClose={() => setActive(undefined)} />
}

type Box = { top: number; left: number; width: number; height: number }
function TourOverlay({ tour, onIndex, onClose }: {
  tour: ActiveTour; onIndex: (index: number) => void; onClose: () => void
}) {
  const step = tour.steps[tour.index]
  const card = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<{ box: Box; top: number; left: number; below: boolean }>()
  const target = visible(step.target)
  const host = target?.closest('dialog[open]') ?? document.body
  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    card.current?.focus({ preventScroll: true })
    return () => { if (previous?.isConnected) previous.focus({ preventScroll: true }) }
  }, [])
  useEffect(() => {
    const element = visible(step.target)
    if (!element) return
    element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    let frame = 0
    const measure = () => {
      frame = 0
      if (!element.isConnected || !element.getClientRects().length) return
      const r = element.getBoundingClientRect()
      const width = window.innerWidth, height = window.innerHeight
      const box = { left: Math.max(6, r.left - 5), top: Math.max(6, r.top - 5),
        width: Math.max(0, Math.min(width - 6, r.right + 5) - Math.max(6, r.left - 5)),
        height: Math.max(0, Math.min(height - 6, r.bottom + 5) - Math.max(6, r.top - 5)) }
      const ch = card.current?.offsetHeight ?? 230, cw = card.current?.offsetWidth ?? 460
      const below = box.top + box.height + ch + 24 <= height
      let top = below ? box.top + box.height + 14 : box.top - ch - 14
      let left = box.left + (box.width - cw) / 2
      // Tall/narrow panels: place the card beside the target if vertical space is insufficient.
      if (top < 10) {
        top = Math.max(10, (height - ch) / 2)
        if (box.left >= cw + 24) left = box.left - cw - 14
        else if (width - box.left - box.width >= cw + 24) left = box.left + box.width + 14
        else top = Math.max(10, height - ch - 12)
      }
      setLayout({ box, top: Math.max(10, Math.min(top, height - ch - 10)),
        left: Math.max(10, Math.min(left, width - cw - 10)), below })
    }
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    const resize = new ResizeObserver(schedule)
    resize.observe(element)
    if (card.current) resize.observe(card.current)
    window.addEventListener('resize', schedule)
    document.addEventListener('scroll', schedule, true)
    return () => {
      resize.disconnect(); cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      document.removeEventListener('scroll', schedule, true)
    }
  }, [step])
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
      if (event.key === 'Tab') {
        const controls = [card.current, visible(step.target)].flatMap(root => root ?
          [...(root.matches('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href]') ? [root] : []), ...root.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href]')] : [])
          .filter(node => node.getClientRects().length > 0)
        if (!controls.length) return
        const i = controls.indexOf(document.activeElement as HTMLElement)
        event.preventDefault()
        controls[(i + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus()
      }
    }
    document.addEventListener('keydown', keyboard, true)
    return () => document.removeEventListener('keydown', keyboard, true)
  }, [onClose, step])
  const b = layout?.box
  return createPortal(<div className="attendance-tour-layer" onClick={event => event.stopPropagation()} onPointerDown={event => event.stopPropagation()}>
    {b && <>
      <div className="attendance-tour-shade" style={{ top: 0, left: 0, width: '100%', height: b.top }} />
      <div className="attendance-tour-shade" style={{ top: b.top + b.height, left: 0, width: '100%', bottom: 0 }} />
      <div className="attendance-tour-shade" style={{ top: b.top, left: 0, width: b.left, height: b.height }} />
      <div className="attendance-tour-shade" style={{ top: b.top, left: b.left + b.width, right: 0, height: b.height }} />
      <div className="attendance-tour-focus" style={b} />
    </>}
    {layout?.below && <div className="attendance-tour-arrow" style={{ top: layout.top - 6, left: Math.max(layout.left + 22, Math.min(layout.left + 420, layout.box.left + layout.box.width / 2)) }} />}
    <div ref={card} className="attendance-tour-card" role="dialog" aria-label="考勤新手指引"
      aria-labelledby="attendance-tour-title" aria-describedby="attendance-tour-text" tabIndex={-1}
      style={{ top: layout?.top ?? 12, left: layout?.left ?? 12, visibility: layout ? 'visible' : 'hidden' }}>
      <div className="attendance-tour-top"><span>新手指引 · {tour.index + 1} / {tour.steps.length}</span>
        <button type="button" aria-label="关闭新手指引" onClick={onClose}>×</button></div>
      <h2 id="attendance-tour-title">{step.title}</h2>
      <p id="attendance-tour-text">{step.text}</p>
      <div className="attendance-tour-actions">
        <button type="button" className="attendance-tour-skip" onClick={onClose}>跳过指引</button>
        <div>{tour.index > 0 && <button type="button" className="secondary" onClick={() => onIndex(tour.index - 1)}>上一步</button>}
          <button type="button" onClick={() => tour.index < tour.steps.length - 1 ? onIndex(tour.index + 1) : onClose()}>
            {tour.index < tour.steps.length - 1 ? '下一步 →' : step.action ? '开始操作' : '完成指引'}
          </button></div>
      </div>
    </div>
  </div>, host)
}
