import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { attendanceTours, readTourMemory, tourStorageKey } from './tour-steps'
import type { TourMemory, TourPage, TourStep } from './tour-steps'
import './attendance-tour.css'

let sessionMemory: TourMemory | undefined
/** 判断目标元素当前是否可用于引导定位。 */
function visible(selector: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>(selector)].find(/* 选取实际可见的页面节点作为引导定位目标。 */ node =>
    node.getClientRects().length > 0 && !node.closest('[hidden]') && getComputedStyle(node).visibility !== 'hidden')
}
/** 识别当前页面以选取适用步骤。 */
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
/** 协调指引进度、目标元素和已读状态。 */
export function AttendanceTour({ ready, existing }: { ready: boolean; existing: boolean }) {
  const [active, setActive] = useState<ActiveTour>()
  const memory = useRef<TourMemory | undefined>(undefined)
  const previousPage = useRef<TourPage | undefined>(undefined)
  const replay = useRef(false)
  const { search } = useLocation()
  const navigate = useNavigate()
  useEffect(/* 挂载时同步当前路由、引导阅读记录与打开事件。 */ () => {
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
    /** 保存当前指引记忆。 */
    function save() {
      sessionMemory = memory.current
      try { localStorage.setItem(tourStorageKey, JSON.stringify(memory.current)) } catch { /* Never block work. */ }
    }
    save()
    let frame = 0
    /** 路由和页面入口变化后重新决定是否展示对应阶段的引导。 */
    function sync() {
      frame = 0
      const page = currentPage()
      if (page === previousPage.current && !replay.current) {
        if (page) setActive(/* 保留同一引导已读到的位置，切换阶段时按新阶段初始化。 */ previous => {
          if (!previous) return previous
          const steps = attendanceTours[page].filter(/* 保留满足“visible(s.target)”的记录。 */ s => visible(s.target))
          if (steps.map(/* 转换 steps 中的每一项，取出标题。 */ s => s.title).join('|') === previous.steps.map(/* 转换 steps 中的每一项，取出标题。 */ s => s.title).join('|')) return previous
          if (!steps.length) return undefined
          const index = steps.findIndex(/* 定位首个满足“标题等于标题”的记录位置。 */ s => s.title === previous.steps[previous.index].title)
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
      const steps = attendanceTours[page].filter(/* 保留满足“visible(s.target)”的记录。 */ s => visible(s.target))
      if (!steps.length) { setActive(undefined); return }
      if (!state.seen.includes(page)) state.seen.push(page)
      save()
      setActive({ page, steps, index: 0 })
    }
    /** 推迟同步直到页面可定位目标。 */
    const schedule = () => { if (!frame) frame = requestAnimationFrame(sync) }
    /** 从头启动指引。 */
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
    return /* 卸载时移除页面监听，防止同一次打开重复触发引导。 */ () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('jx-attendance-tour', restart)
    }
  }, [ready, existing, search, navigate])
  return active && <TourOverlay key={active.page} tour={active}
    onIndex={/* 保留本次引导上下文，切换正在阅读的步骤。 */ index => setActive({ ...active, index })} onClose={/* 关闭当前引导层并释放页面交互。 */ () => setActive(undefined)} />
}

type Box = { top: number; left: number; width: number; height: number }
/** 把当前步骤定位到实际控件，并提供可关闭、可翻页的引导。 */
export function TourOverlay({ tour, onIndex, onClose, cleaning = false, nextLabel }: {
  tour: Pick<ActiveTour, 'steps' | 'index'>; cleaning?: boolean; nextLabel?: string; onIndex: (index: number) => void; onClose: () => void
}) {
  const step = tour.steps[tour.index]
  const card = useRef<HTMLDivElement>(null)
  const [layout, setLayout] = useState<{ box: Box; top: number; left: number; below: boolean }>()
  const target = visible(step.target)
  const host = target?.closest('dialog[open]') ?? document.body
  useEffect(/* 同步组件与外部状态，将焦点移到目标控件。 */ () => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : undefined
    card.current?.focus({ preventScroll: true })
    return /* 退出当前作用域时，将焦点移到目标控件。 */ () => { if (previous?.isConnected) previous.focus({ preventScroll: true }) }
  }, [])
  useEffect(/* 在页面尺寸和目标位置变化时更新浮层，维护键盘操作范围。 */ () => {
    const element = visible(step.target)
    if (!element) return
    const initial = element.getBoundingClientRect()
    if (!cleaning || initial.top < 52 || initial.bottom > innerHeight || initial.left < 0 || initial.right > innerWidth) element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    let frame = 0
    /** 测量控件位置以放置引导层。 */
    const measure = () => {
      frame = 0
      if (!element.isConnected || !element.getClientRects().length) return
      const r = element.getBoundingClientRect()
      const width = window.innerWidth, height = window.innerHeight
      const box = { left: Math.max(6, r.left - 5), top: Math.max(6, r.top - 5),
        width: Math.max(0, Math.min(width - 6, r.right + 5) - Math.max(6, r.left - 5)),
        height: Math.max(0, Math.min(height - 6, r.bottom + 5) - Math.max(6, r.top - 5)) }
      const ch = card.current?.offsetHeight ?? 230, cw = card.current?.offsetWidth ?? 460
      const preferAbove = cleaning && tour.index === 4 && box.top >= ch + 24
      const below = !preferAbove && box.top + box.height + ch + 24 <= height
      let top = below ? box.top + box.height + 14 : box.top - ch - 14
      let left = cleaning ? (preferAbove ? box.left + box.width - cw : box.left) : box.left + (box.width - cw) / 2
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
    /** 安排重新测量以跟随页面变化。 */
    const schedule = () => { if (!frame) frame = requestAnimationFrame(measure) }
    measure()
    const resize = new ResizeObserver(schedule)
    resize.observe(element)
    if (card.current) resize.observe(card.current)
    window.addEventListener('resize', schedule)
    document.addEventListener('scroll', schedule, true)
    return /* 关闭浮层时清理定位、键盘等监听并恢复页面交互。 */ () => {
      resize.disconnect(); cancelAnimationFrame(frame)
      window.removeEventListener('resize', schedule)
      document.removeEventListener('scroll', schedule, true)
    }
  }, [step, cleaning, tour.index, target])
  useEffect(/* 同步组件与外部状态，注册事件监听。 */ () => {
    /** 处理指引中的键盘操作。 */
    const keyboard = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose() }
      if (!cleaning && event.key === 'Tab') {
        const controls = [card.current, visible(step.target)].flatMap(/* 汇集引导面板和可见目标中的交互元素，以便限制焦点范围。 */ root => root ?
          [...(root.matches('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href]') ? [root] : []), ...root.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, a[href]')] : [])
          .filter(/* 保留满足“长度大于0”的记录。 */ node => node.getClientRects().length > 0)
        if (!controls.length) return
        const i = controls.indexOf(document.activeElement as HTMLElement)
        event.preventDefault()
        controls[(i + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus()
      }
    }
    document.addEventListener('keydown', keyboard, true)
    return /* 退出当前作用域时，解绑事件监听。 */ () => document.removeEventListener('keydown', keyboard, true)
  }, [onClose, step, cleaning])
  const b = layout?.box
  return createPortal(<div className={cleaning ? "attendance-tour-layer cleaning-tour" : "attendance-tour-layer"} onClick={/* 按下指针时，阻止当前事件继续冒泡。 */ event => event.stopPropagation()} onPointerDown={/* 点击时，阻止当前事件继续冒泡。 */ event => event.stopPropagation()}>
    {b && <>
      <div className="attendance-tour-shade" style={{ top: 0, left: 0, width: '100%', height: b.top }} />
      <div className="attendance-tour-shade" style={{ top: b.top + b.height, left: 0, width: '100%', bottom: 0 }} />
      <div className="attendance-tour-shade" style={{ top: b.top, left: 0, width: b.left, height: b.height }} />
      <div className="attendance-tour-shade" style={{ top: b.top, left: b.left + b.width, right: 0, height: b.height }} />
      <div className="attendance-tour-focus" style={b} />
    </>}
    {layout && (layout.below || cleaning) && <div className="attendance-tour-arrow" style={{ top: layout.below ? layout.top - 6 : layout.top + (card.current?.offsetHeight ?? 0) - 6, transform: layout.below ? undefined : 'rotate(225deg)', left: Math.max(layout.left + 16, Math.min(layout.left + (card.current?.offsetWidth ?? 460) - 24, layout.box.left + layout.box.width / 2 - 6)) }} />}
    <div ref={card} className="attendance-tour-card" role="dialog" aria-label={cleaning ? "数据清洗新手指引" : "考勤新手指引"}
      aria-labelledby="attendance-tour-title" aria-describedby="attendance-tour-text" tabIndex={-1}
      style={{ top: layout?.top ?? 12, left: layout?.left ?? 12, visibility: layout ? 'visible' : 'hidden' }}>
      <div className="attendance-tour-top"><span>新手指引 · {tour.index + 1} / {tour.steps.length}</span>
        <button type="button" aria-label="关闭新手指引" onClick={onClose}>×</button></div>
      <h2 id="attendance-tour-title">{step.title}</h2>
      <p id="attendance-tour-text">{step.text}</p>
      <div className="attendance-tour-actions">
        <button type="button" className="attendance-tour-skip" onClick={onClose}>跳过指引</button>
        <div>{tour.index > 0 && <button type="button" className="secondary" onClick={/* 点击时，通知调用方执行 onIndex。 */ () => onIndex(tour.index - 1)}>上一步</button>}
          <button type="button" onClick={/* 点击时，按索引小于tour.steps.length - 1选择对应结果。 */ () => tour.index < tour.steps.length - 1 ? onIndex(tour.index + 1) : onClose()}>
            {nextLabel ?? (tour.index < tour.steps.length - 1 ? '下一步 →' : step.action ? '开始操作' : '完成指引')}
          </button></div>
      </div>
    </div>
  </div>, host)
}
