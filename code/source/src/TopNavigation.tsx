import { useAccount } from './account/context'
import { accountsEnabled } from './account/client'
import { openAttendanceHelp } from './attendance/AttendanceHelp'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, NavLink } from 'react-router-dom'
import type { Tool } from './domain/project'
import { ToolIcon } from './ToolIcon'
import { tools } from './tool-directory'

/** 管理可展开的导航菜单。 */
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

  useEffect(/* 菜单展开期间监听外部点击和 Esc，收起后解除监听。 */ () => {
    if (!open) return
    /** 关闭展开菜单并同步控件状态。 */
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false)
    }
    /** 处理退出键以收起菜单。 */
    function escape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      if (root.current?.contains(document.activeElement)) trigger.current?.focus()
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', escape)
    return /* 退出当前作用域时，解绑事件监听。 */ () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [open])

  return (
    <div
      className={'top-disclosure' + (hover ? '' : ' top-disclosure-end')}
      ref={root}
      onPointerEnter={/* 鼠标悬停时展开工具菜单，触屏仍通过点击操作。 */ (event) => {
        if (hover && event.pointerType === 'mouse') setOpen(true)
      }}
      onPointerLeave={/* 鼠标移出工具菜单时，仅在焦点也位于菜单外时收起。 */ (event) => {
        if (
          hover &&
          event.pointerType === 'mouse' &&
          !event.currentTarget.contains(document.activeElement)
        )
          setOpen(false)
      }}
      onBlur={/* 仅当新焦点位于整个菜单外时收起，允许用户在菜单项之间切换。 */ (event) => {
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
        onClick={/* 鼠标悬停已展开时保留菜单，键盘和触屏点击时切换开合。 */ (event) => {
          // 鼠标悬停已展开时，点击工具按钮保持展开；键盘和触屏点击则切换。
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

/** 显示站点导航并标记当前工具。 */
export function TopNavigation({ currentTool }: { currentTool?: Tool }) {
  const account = useAccount()
  const current = tools.find(/* 查找首个满足“path等于currentTool”的记录。 */ (tool) => tool.path === currentTool)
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
          {tools.map(/* 转换 tools 中的每一项，生成NavLink 组件。 */ (tool) => (
            <NavLink key={tool.path} to={'/' + tool.path}>
              <ToolIcon name={tool.path} />
              {tool.label}
            </NavLink>
          ))}
        </Disclosure>
        <NavLink to="/services">增值服务</NavLink>
        <NavLink to="/help">帮助中心</NavLink>
        <NavLink to="/support" target={currentTool ? "_blank" : undefined} rel="noopener">支持与反馈</NavLink>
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
                {account.user ? '用' : '访'}
              </span>
              {account.user?.label ?? '访客'}
            </>
          }
          id="top-guest"
        >
          {accountsEnabled && account.user && <Link to="/account">账号设置</Link>}
          {accountsEnabled && <button className="jx-account-item" onClick={account.login}>{account.user ? '切换账号' : '登录'}</button>}
          {account.user && <button className="jx-account-item" onClick={account.logout}>退出账号</button>}
          <Link to="/help" onClick={/* 考勤页就地打开帮助窗口，其余页面沿链接进入帮助中心。 */ event => {
            if (currentTool === 'attendance') {
              event.preventDefault()
              openAttendanceHelp()
            }
          }}>使用帮助</Link>
          <Link to="/about/local-data">本地数据说明</Link>
        </Disclosure>
      </div>
    </header>
  )
}
