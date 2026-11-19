import { openAttendanceHelp } from './attendance/AttendanceHelp'
import { openFeedback } from './operations/client'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import type { Tool } from './domain/project'
import { ToolIcon } from './ToolIcon'
import { tools } from './tool-directory'

function Disclosure({
  label,
  id,
  children,
  active,
  hover,
}: {
  label: ReactNode
  id: string
  children: ReactNode
  active?: boolean
  hover?: boolean
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      if (root.current?.contains(document.activeElement)) trigger.current?.focus()
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <div
      className={'top-disclosure' + (hover ? '' : ' top-disclosure-end')}
      ref={root}
      onPointerEnter={(event) => {
        if (hover && event.pointerType === 'mouse') setOpen(true)
      }}
      onPointerLeave={(event) => {
        if (
          hover &&
          event.pointerType === 'mouse' &&
          !event.currentTarget.contains(document.activeElement)
        )
          setOpen(false)
      }}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
    >
      <button
        className="top-control"
        type="button"
        data-active={active || undefined}
        ref={trigger}
        aria-expanded={open}
        aria-controls={id}
        onClick={(event) => {
          // A mouse click inside an already hovered tools trigger keeps it open.
          if (hover && event.detail > 0 && matchMedia('(hover: hover) and (pointer: fine)').matches)
            setOpen(true)
          else setOpen(!open)
        }}
      >
        {label}
        <svg aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none">
          <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      <div className="top-panel" id={id} hidden={!open}>
        {children}
      </div>
    </div>
  )
}

export function TopNavigation({ currentTool }: { currentTool?: Tool }) {
  const current = tools.find((tool) => tool.path === currentTool)
  return (
    <header className="top-header">
      <Link className="top-brand" to="/" aria-label="JX TOOLS">
        <span className="top-mark" aria-hidden="true">
          JX
        </span>
        <span aria-hidden="true">TOOLS</span>
      </Link>
      <nav className="top-nav" aria-label="主导航">
        <NavLink end to="/">
          首页
        </NavLink>
        <Disclosure label="工具" id="top-tools" active={!!current} hover>
          {tools.map((tool) => (
            <NavLink key={tool.path} to={'/' + tool.path}>
              <ToolIcon name={tool.path} />
              {tool.label}
            </NavLink>
          ))}
        </Disclosure>
        <NavLink to="/services">增值服务</NavLink>
        <NavLink to="/help">帮助中心</NavLink>
        <NavLink to="/support" onClick={event => { if (currentTool) { event.preventDefault(); openFeedback(currentTool) } }}>支持与反馈</NavLink>
      </nav>
      {current && (
        <span className="top-context">
          <ToolIcon name={current.path} />
          {current.label}
        </span>
      )}
      <div className="top-account">
        <NavLink to="/about">关于 JX</NavLink>
        <Disclosure
          label={
            <>
              <span className="top-avatar" aria-hidden="true">
                访
              </span>
              访客
            </>
          }
          id="top-guest"
        >
          <Link to="/help" onClick={event => {
            if (currentTool === 'attendance') {
              event.preventDefault()
              openAttendanceHelp()
            }
          }}>使用帮助</Link>
          <Link to="/about/local-data">本地数据说明</Link>
          <Link to="/admin">管理后台</Link>
        </Disclosure>
      </div>
    </header>
  )
}
