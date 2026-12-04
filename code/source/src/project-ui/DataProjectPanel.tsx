import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

type PanelProps = {
  reportManager?:boolean
  version: ReactNode
  transfer: ReactNode
  versionActions?: ReactNode
  history?: { undo?: () => void, redo?: () => void }
  disabled: boolean
  initialOpen: boolean
  backup: () => void
  restore: () => void
  restoreDisabled: boolean
}

const paths = {
  undo: 'M9 4 4 9l5 5M4 9h9a7 7 0 0 1 7 7v2',
  redo: 'm15 4 5 5-5 5M20 9h-9a7 7 0 0 0-7 7v2',
  backup: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
  restore: 'M4 10a8 8 0 1 1 2 8M4 4v6h6',
}

/** 入口、历史操作和项目按钮使用同一套线性图标。 */
function PanelIcon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={paths[name]} />
  </svg>
}

/** 只有支持结果撤销的模块才传入 history，版本读写仍由所属模块负责。 */
export function DataProjectPanel(props: PanelProps) {
  const [open, setOpen] = useState(props.initialOpen)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => { setOpen(props.initialOpen) }, [props.initialOpen])
  useLayoutEffect(() => {
    const button = trigger.current
    const content = panel.current
    if (!open || !button || !content) return
    /** 保持弹层与入口右边缘对齐，窄屏和滚动时留在视口内。 */
    function position() {
      if (!button || !content) return
      const rect = button.getBoundingClientRect()
      const width = document.documentElement.clientWidth
      const height = window.innerHeight
      const below = height - rect.bottom - 16
      const above = rect.top - 16
      const useAbove = below < content.scrollHeight && above > below
      content.style.maxHeight = Math.max(48, useAbove ? above : below) + 'px'
      content.style.left = Math.max(8, Math.min(rect.right - content.offsetWidth, width - 8 - content.offsetWidth)) + 'px'
      content.style.top = (useAbove ? Math.max(8, rect.top - content.offsetHeight - 8) : rect.bottom + 8) + 'px'
    }
    function outside(event: Event) {
      const target = event.target
      if (target instanceof Node && !content?.contains(target) && !button?.contains(target)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        setOpen(false)
        button?.focus()
      }
    }
    position()
    const resize = new ResizeObserver(position)
    resize.observe(content)
    resize.observe(button)
    window.addEventListener('resize', position)
    document.addEventListener('scroll', position, true)
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside)
    document.addEventListener('keydown', escape)
    return () => {
      resize.disconnect()
      window.removeEventListener('resize', position)
      document.removeEventListener('scroll', position, true)
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  function projectAction(action: () => void) {
    setOpen(false)
    trigger.current?.focus()
    action()
  }
  return <>
    <button type="button" className={'secondary jx-data-project-trigger jx-dropdown-button'+(props.reportManager?' jx-report-manager':'')}
      ref={trigger} aria-expanded={open} aria-controls={id} disabled={props.disabled}
      onClick={() => setOpen(value => !value)}>{props.reportManager?<><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3 7V5a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z"/></svg>项目管理</>:'数据与项目'}</button>
    {open && <div id={id} ref={panel} className="jx-data-project-panel" role="region" aria-label={props.reportManager?'项目管理':'数据与项目'}>
      <strong>数据版本</strong>
      <div className="jx-data-project-version">
        {props.version}
        {props.history && (['undo', 'redo'] as const).map(action => {
          const label = action === 'undo' ? '撤销上次清洗结果' : '恢复上次清洗结果'
          return <button type="button" key={action} className="secondary" title={label} aria-label={label}
            disabled={props.disabled || !props.history?.[action]} onClick={props.history![action]}><PanelIcon name={action} /></button>
        })}
      </div>
      {props.versionActions}
      {props.transfer}
      <div className="jx-data-project-actions">
        <strong>项目</strong>
        <div><button type="button" className="secondary" disabled={props.disabled} onClick={() => projectAction(props.backup)}>
          <PanelIcon name="backup" />备份项目</button>
          <button type="button" className="secondary" disabled={props.disabled || props.restoreDisabled} onClick={() => projectAction(props.restore)}>
            <PanelIcon name="restore" />恢复项目</button></div>
      </div>
    </div>}
  </>
}
