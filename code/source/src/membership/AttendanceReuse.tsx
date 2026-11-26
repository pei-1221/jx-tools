import type { DataVersion } from '../domain/project'
import { useMemo, useState } from 'react'
import { validateRules } from '../domain/attendance-workbench/rules'
import type { AttendanceSource, AttendanceWorkspace } from '../domain/attendance-workbench/types'
import { dataTask } from '../workers/client'
import { ReusePanel } from './ReusePanel'
import { groupedReports, type ShiftGroup } from './reuse-data'

/** 采集当前规则的适用人群；月度补卡、请假、特殊工作日均从本次项目读取。 */
export function AttendanceReuse({source:original,input,employeeColumn,sourceBytes,workspace,month,batch,disabled}:{input:DataVersion; employeeColumn:number; sourceBytes?:Uint8Array; source:AttendanceSource;workspace:AttendanceWorkspace;month:string;batch:string;disabled:boolean}) {
  const source = useMemo(()=>{
    if(original.layout!=='mapped')return original
    const cols=input.rows[0]?.flatMap((cell,i)=>['部门','所属部门','部门名称'].includes(String(cell).trim())?[i]:[]) ?? []
    if(cols.length!==1)return original
    const departments=new Map<string,string>()
    for(const row of input.rows.slice(1)){
      const id=String(row[employeeColumn]??'').trim(), dept=String(row[cols[0]]??'').trim()
      if(id && dept)departments.set(id,!departments.has(id) || departments.get(id)===dept ? dept : '')
    }
    return {...original,employees:original.employees.map(e=>({...e,department:departments.get(e.id) ?? e.department}))}
  },[original,input,employeeColumn])
  const [groups,setGroups] = useState<ShiftGroup[]>([]), [by,setBy] = useState<ShiftGroup['by']>('all'), [value,setValue] = useState('')
  const [error,setError] = useState('')
  const options = by==='employee' ? source.employees.map(e=>({value:e.id,label:e.name+'（'+e.id+'）'})) :
    [...new Set(source.employees.map(e=>e.department).filter(Boolean))].map(d=>({value:d,label:d}))
  const pick=by==='all'?'':options.some(o=>o.value===value)?value:options[0]?.value ?? ''
  function group():ShiftGroup {
    validateRules(workspace.rules)
    if(by!=='all' && !pick)throw Error('当前表中没有可选的部门或员工。')
    return {by,value:pick,rules:{...structuredClone(workspace.rules),workDates:[],restDates:[]}}
  }
  return <ReusePanel module="attendance" batch={batch} sourceBytes={sourceBytes} disabled={disabled}
    capture={()=>groups.length?groups:[group()]} prepare={async saved=>{
      const {tables,draft}=groupedReports(saved,source,month,workspace)
      return {bytes:await dataTask('exportTables',{tables}),name:month+'-考勤'+(draft?'核对稿':'报表')+'.xlsx'}
    }}>
    <label>此班次适用 <select value={by} onChange={e=>{setBy(e.target.value as ShiftGroup['by']);setValue('')}}><option value="all">全体员工</option><option value="department">指定部门</option><option value="employee">指定员工</option></select></label>
    {by!=='all' && <select aria-label="选择部门或员工" value={pick} onChange={e=>setValue(e.target.value)}>{options.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select>}
    <button type="button" className="secondary" onClick={()=>{try {const g=group();setGroups(old=>[...old.filter(a=>a.by!==g.by || a.value!==g.value),g]);setError('')}catch(e){setError(e instanceof Error?e.message:'请核对班次。')}}}>加入当前班次</button>
    {groups.map(g=><button type="button" className="secondary" key={g.by+':'+g.value} aria-label={'移除班次 '+(g.value || '全体员工')} onClick={()=>setGroups(groups.filter(a=>a!==g))}>{g.value || '全体员工'} ×</button>)}
    {error && <span role="alert">{error}</span>}
  </ReusePanel>
}
