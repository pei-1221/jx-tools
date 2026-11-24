import { useId, useEffect, useRef, useState, type ReactNode } from 'react'

type Props = {
  label: string
  trigger: ReactNode
  children: (close: () => void) => ReactNode
  className?: string
  disabled?: boolean
}

/** 工具浮层共用外部点击、键盘退出和焦点返回行为。 */
export function WorkbenchPopover({label, trigger, children, className = '', disabled}: Props) {
  const [expanded, setExpanded] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const id = useId()

  useEffect(/* 弹层展开期间监听外部指针事件。 */ () => {
    if (!expanded) return
    /** 点击弹层外部时收起面板。 */
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setExpanded(false)
    }
    document.addEventListener('pointerdown', outside)
    return /* 卸载或收起时移除外部监听。 */ () => document.removeEventListener('pointerdown', outside)
  }, [expanded])

  /** 收起弹层并恢复触发按钮焦点。 */
  function close() {
    setExpanded(false)
    button.current?.focus({preventScroll:true})
  }
  return <div ref={root} className={'jq-popover ' + className}
    onBlur={/* 焦点移出容器时收起弹层。 */ e => {if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setExpanded(false)}}
    onKeyDown={/* 按退出键关闭并阻止误关外层。 */ e => {if (expanded && e.key === 'Escape') {e.stopPropagation(); close()}}}>
    <button ref={button} type="button" className="secondary jq-pop-trigger" aria-label={label}
      aria-expanded={expanded} aria-controls={expanded ? id : undefined} disabled={disabled}
      onClick={/* 切换弹层的展开状态。 */ () => setExpanded(!expanded)}>{trigger}</button>
    {expanded && <div id={id} className="jq-pop-content">{children(close)}</div>}
  </div>
}
