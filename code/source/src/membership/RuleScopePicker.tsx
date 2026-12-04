import { scopeNames } from './roster-list'
import { useState } from 'react'
import type { Scope } from '../domain/attendance-workbench/roster'
import type { Employee } from '../domain/attendance-workbench/types'

/** 部门与员工分别标识；重名部门与工号不会相互覆盖。 */
export function sameScope(a: Scope, b: Scope) { return a.by === b.by && a.value === b.value }

/** 同一部门内的显式员工由部门覆盖。全体员工与其他范围互斥。 */
export function toggleScope(scopes: Scope[], next: Scope, employees: Employee[]): Scope[] {
  if (scopes.some(scope => sameScope(scope, next))) return scopes.filter(scope => !sameScope(scope, next))
  if (next.by === 'all') return [next]
  const members = new Set(employees.filter(p => p.department === next.value).map(p => p.id))
  return [...scopes.filter(scope => scope.by !== 'all' && !(next.by === 'department' && scope.by === 'employee' && members.has(scope.value))), next]
}

type PickerProps = {
  scopes: Scope[]
  employees: Employee[]
  change: (next: Scope[]) => void
  panelId: string
  panel?: boolean
  open: boolean
  toggle: (open: boolean) => void
}

/** 触发按钮占一列，选项面板占下一整行，共用同一组选中范围。 */
export function RuleScopePicker({ scopes, employees, change, panelId, panel, open, toggle }: PickerProps) {
  const [query, search] = useState('')
  const triggerId = panelId + '-trigger'
  const names = new Map(employees.map(person => [person.id, person.name + '（' + person.id + '）']))
  const title = (scope: Scope) => scope.by === 'all' ? '全体员工' : scope.by === 'department' ? scope.value : names.get(scope.value) || scope.value
  const selected = scopes.map(scopeNames(employees)).join('、') || '选择部门或员工'

  if (!panel) return <div className="jx-scope-field">
    <label htmlFor={triggerId}>适用范围</label>
    <button type="button" id={triggerId} className="jx-scope-trigger" aria-expanded={open} aria-controls={panelId} title={selected} onClick={() => toggle(!open)}>
      <span>{selected}</span><i aria-hidden="true" />
    </button>
  </div>

  const departments = [...new Set(employees.map(person => person.department))].filter(Boolean)
  const choices: Scope[] = [{by:'all',value:''}, ...departments.map(value => ({by:'department' as const,value})), ...employees.map(person => ({by:'employee' as const,value:person.id}))]
  const selectedDepartments = new Set(scopes.filter(scope => scope.by === 'department').map(scope => scope.value))
  const employeeDept = new Map(employees.map(person => [person.id, person.department]))
  const filtered = choices.filter(scope => title(scope).toLowerCase().includes(query.trim().toLowerCase()))

  function finish() {
    toggle(false)
    document.getElementById(triggerId)?.focus()
  }

  return <section id={panelId} className="jx-scope-panel" aria-label="选择适用范围" onKeyDown={event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish() }
  }}>
    <input type="search" aria-label="搜索部门、姓名或工号" placeholder="搜索部门、姓名或工号" value={query} onChange={e => search(e.target.value)} />
    <div className="jx-scope-options">
      {(['all','department','employee'] as const).map(kind => {
        const items = filtered.filter(scope => scope.by === kind)
        return items.length > 0 && <div key={kind}>
          {kind !== 'all' && <small>{kind === 'department' ? '部门' : '员工'}</small>}
          {items.map(scope => {
            const covered = scope.by === 'employee' && selectedDepartments.has(employeeDept.get(scope.value) || '')
            return <label key={scope.value}>
              <input type="checkbox" disabled={covered} checked={covered || scopes.some(s => sameScope(s,scope))} onChange={() => change(toggleScope(scopes,scope,employees))} />
              <span>{title(scope)}</span>
            </label>
          })}
        </div>
      })}
      {!filtered.length && <p>未找到匹配的部门或员工。</p>}
    </div>
    <div className="jx-scope-panel-footer"><button type="button" className="text" onClick={finish}>完成选择</button></div>
  </section>
}
