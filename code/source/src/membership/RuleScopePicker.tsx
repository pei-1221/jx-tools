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

/** 支持部门、姓名及工号搜索；父部门覆盖的员工显示勾选状态。 */
export function RuleScopePicker({ scopes, employees, change }: { scopes: Scope[]; employees: Employee[]; change: (scopes: Scope[]) => void }) {
  const [query, search] = useState('')
  const departments = [...new Set(employees.map(person => person.department))].filter(Boolean)
  const names = new Map(employees.map(person => [person.id, person.name+'（'+person.id+'）']))
  const title = (scope: Scope) => scope.by === 'all' ? '全体员工' : scope.by === 'department' ? scope.value : names.get(scope.value) || scope.value
  const choices: Scope[] = [{by:'all',value:''}, ...departments.map(value => ({by:'department' as const,value})), ...employees.map(person => ({by:'employee' as const,value:person.id}))]
  const selectedDepartments = new Set(scopes.filter(scope => scope.by === 'department').map(scope => scope.value))
  const employeeDept = new Map(employees.map(person => [person.id,person.department]))
  return <div className="jx-rule-picker"><span>适用范围</span><details><summary aria-label={'适用范围，'+(scopes.map(title).join('、') || '请选择')}>{scopes.map(title).join('、') || '选择部门或员工'}</summary>
    <input type="search" aria-label="搜索部门、姓名或工号" placeholder="搜索部门、姓名或工号" value={query} onChange={e=>search(e.target.value)}/>
    <div className="jx-rule-choices">{(['all','department','employee'] as const).map(kind=>{
      const items = choices.filter(scope=>scope.by===kind && title(scope).toLowerCase().includes(query.trim().toLowerCase()))
      return items.length>0 && <div key={kind}>{kind!=='all' && <small>{kind==='department'?'部门':'员工'}</small>}{items.map(scope=>{
        const covered = scope.by==='employee' && selectedDepartments.has(employeeDept.get(scope.value) || '')
        return <label key={scope.value}><input type="checkbox" checked={covered || scopes.some(s=>sameScope(s,scope))} disabled={covered} onChange={()=>change(toggleScope(scopes,scope,employees))}/>{title(scope)}</label>
      })}</div>
    })}</div><button type="button" className="text" onClick={e=>{const d=e.currentTarget.closest('details');if(d){d.open=false;d.querySelector('summary')?.focus()}}}>完成选择</button>
  </details></div>
}
