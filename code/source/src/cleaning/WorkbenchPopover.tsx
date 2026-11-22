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

  useEffect(() => {
    if (!expanded) return
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setExpanded(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [expanded])

  function close() {
    setExpanded(false)
    button.current?.focus({preventScroll:true})
  }
  return <div ref={root} className={'jq-popover ' + className}
    onBlur={e => {if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) setExpanded(false)}}
    onKeyDown={e => {if (expanded && e.key === 'Escape') {e.stopPropagation(); close()}}}>
    <button ref={button} type="button" className="secondary jq-pop-trigger" aria-label={label}
      aria-expanded={expanded} aria-controls={expanded ? id : undefined} disabled={disabled}
      onClick={() => setExpanded(!expanded)}>{trigger}</button>
    {expanded && <div id={id} className="jq-pop-content">{children(close)}</div>}
  </div>
}
