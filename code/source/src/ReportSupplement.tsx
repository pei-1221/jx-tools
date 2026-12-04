import { useEffect, useMemo, useRef, useState } from 'react'
import type { Project, DataVersion, Tool } from './domain/project'
import type { useLocalProject } from './useLocalProject'

type Store = ReturnType<typeof useLocalProject>
type Change = (project:Project)=>Project

// Keep the ordinary cleaning workspace intact while editing the report's source rows.
export function useSupplementWorkspace(raw:Store, mode?:Tool|'home') {
  const token=mode==='cleaning' ? new URLSearchParams(location.hash.split('?')[1]).get('report') : null
  const session=raw.project?.modules.statistics.supplement
  const active=!!token && session?.token===token && !!raw.project?.versions.some(v=>v.id===session.cleaning.inputId)
  const project=useMemo(()=>{
    if(!active || !raw.project)return raw.project
    return {...raw.project,modules:{...raw.project.modules,cleaning:raw.project.modules.statistics.supplement!.cleaning}}
  },[active,raw.project])
  function scoped(change:Change):Change {
    return current=>{
      const session=current.modules.statistics.supplement
      if(!session || session.token!==token)throw Error('补充数据会话已结束。')
      const updated=change({...current,modules:{...current.modules,cleaning:session.cleaning}})
      return {...updated,lastTool:updated.lastTool==='cleaning'?'statistics':updated.lastTool,modules:{...updated.modules,cleaning:current.modules.cleaning,statistics:{
        ...updated.modules.statistics,supplement:{token:session.token,cleaning:updated.modules.cleaning}
      }}}
    }
  }
  const store:Store=active?{...raw,project,commit:fn=>raw.commit(scoped(fn)),edit:fn=>raw.edit(scoped(fn)),transact:fn=>raw.transact(scoped(fn))}:raw
  return {store,active}
}

type ButtonProps={raw:Store; active:boolean; editing:boolean; onReturn:()=>void}
type Layout={input:string;state:Record<string,unknown>;widths?:Record<string,unknown>}
function layout(value:unknown):Layout|undefined {
  if(value && typeof value==='object' && 'state' in value && typeof value.state==='object' && value.state && 'input' in value)
    return value as Layout
}
function fieldKeys(version:DataVersion) {
  const counts=new Map<string,number>()
  const dateColumns=new Set(version.dateCells?.map(entry=>entry[1]))
  const sample=version.rows.slice(1,version.footerRows ? -version.footerRows : undefined)
  return Array.from(version.rows[0]??[],(value,i)=>{
    const name=String(value??'').trim(),n=(counts.get(name)??0)+1
    counts.set(name,n)
    const values=sample.map(row=>row[i]).filter(v=>v!=null && v!=='')
    const date=dateColumns.has(i)||/日期|月份|年月|date|month/i.test(name)||(values.length>0&&values.every(v=>typeof v==='string'&&/^\d{4}[-/.年](?:0?[1-9]|1[0-2])(?:[-/.月T\s]|$)/.test(v.trim())))
    const number=!date && values.length>0 && values.some(v=>typeof v==='number'?Number.isFinite(v):/^[+-]?(?:(?:\d{1,3}(?:[,，]\d{3})+|\d+)(?:\.\d*)?|\.\d+)$/.test(String(v).trim()))
    return {date,number,key:'f'+Array.from(name,c=>c.codePointAt(0)!.toString(16)).join('_')+'x'+n,label:(name||'列 '+(i+1))+(n>1?'（'+n+'）':'')}
  })
}
const scalarFields=['col','date','amount','numerator','denominator','unique']
function usedFields(s:Layout['state']){
  const met=s.met as string[]
  return new Set([...(s.row as string[]),s.col,s.date,s.amount,...Object.keys(s.filters as object),
    ...(met.includes('ratio')?[s.numerator,s.denominator]:[]),...(met.includes('uniq')?[s.unique]:[])].filter(Boolean))
}
function rebind(saved:Layout,id:string,choices:Record<string,string>){
  const state=structuredClone(saved.state)
  const field=(key:string)=>choices[key]??key
  for(const k of scalarFields)if(typeof state[k]==='string')state[k]=field(state[k])
  state.row=(state.row as string[]).map(field)
  state.filters=Object.fromEntries(Object.entries(state.filters as object).map(([k,v])=>[field(k),v]))
  // Sort and width identifiers include the field keys of their columns.
  const column=(key:string)=>key.replace(/f[\da-f_]*x\d+/g,field)
  const sort=state.sort as {key:string}|null
  if(sort)sort.key=column(sort.key)
  const widths=Object.fromEntries(Object.entries(saved.widths??{}).map(([group,values])=>[group,Object.fromEntries(Object.entries(values as object).map(([k,v])=>[column(k),v]))]))
  return {input:id,state,widths,recalculate:true}
}
export function CancelSupplement({raw,onReturn}:{raw:Store;onReturn:()=>void}){
  const token=raw.project?.modules.statistics.supplement?.token
  async function cancel(){
    await raw.run(async()=>{
      await raw.commit(current=>{
        const {supplement,...original}=current.modules.statistics
        if(!supplement || supplement.token!==token)throw Error('补充数据会话已变化。')
        return {...current,lastTool:'statistics',modules:{...current.modules,statistics:original}}
      })
      onReturn()
    })
  }
  return <button type="button" className="secondary" disabled={raw.busy||raw.saving} onClick={()=>void cancel()}>取消本次补充并返回</button>
}
export function ReportSupplement({raw,active,editing,onReturn}:ButtonProps) {
  const dialog=useRef<HTMLDialogElement>(null)
  const [choices,setChoices]=useState<Record<string,string>>({})
  const [problem,setProblem]=useState('')
  const project=raw.project!
  const stats=project.modules.statistics,session=stats.supplement
  const old=project.versions.find(v=>v.id===stats.inputId)!
  const nextId=active && session ? session.cleaning.replayVersionId??session.cleaning.resultId??session.cleaning.inputId : old.id
  const next=project.versions.find(v=>v.id===nextId)!
  const saved=layout(stats.config.report)
  const columns=useMemo(()=>fieldKeys(next),[next])
  function compatible(key:string,c:ReturnType<typeof fieldKeys>[number]){
    if(!saved)return true
    const s=saved.state,met=s.met as string[]
    if(s.date===key && !c.date)return false
    const numeric=(s.amount===key && met.some(k=>!['ratio','count','uniq'].includes(k))) ||
      (met.includes('ratio')&&(key===s.numerator||key===s.denominator))
    return !numeric||c.number
  }
  const missing=(()=>{
    if(!active||!saved||next.id===old.id)return []
    const used=usedFields(saved.state),available=new Map(columns.map(c=>[c.key,c]))
    return fieldKeys(old).filter(f=>used.has(f.key)&&(!available.has(f.key)||!compatible(f.key,available.get(f.key)!)))
  })()
  useEffect(()=>{setChoices({});setProblem('');dialog.current?.close()},[project.id,old.id,next.id])
  async function begin(){
    const token=crypto.randomUUID()
    try {
      await raw.transact(current=>{
        if(current.id!==project.id||current.revision!==project.revision)throw Error('报表已变化，请重新打开。')
        return {...current,modules:{...current.modules,statistics:{...current.modules.statistics,supplement:{
          token,cleaning:{inputId:stats.inputId,config:{trimColumn:-1,deduplicate:false}}
        }}}}
      })
      location.hash='/cleaning?report='+token
    }catch(e){setProblem(e instanceof Error?e.message:'无法打开数据清洗。')}
  }
  async function finish(){
    const mapped=missing.map(f=>choices[f.key])
    if(mapped.some(k=>!k))return
    if(saved){
      const targets=[...usedFields(saved.state)].map(k=>choices[String(k)]??k)
      if(new Set(targets).size!==targets.length){setProblem('请为不同字段分别选择对应列。');return}
    }
    try {
      await raw.transact(current=>{
        const now=current.modules.statistics
        if(current.id!==project.id||current.revision!==project.revision||session?.token!==now.supplement?.token)throw Error('数据已变化，请重新核对。')
        const original={...now}
        delete original.supplement
        const result=next.id===old.id?original:{...original,inputId:next.id,resultId:undefined,config:{
          ...original.config,report:saved?rebind(saved,next.id,choices):undefined
        }}
        return {...current,lastTool:'statistics',modules:{...current.modules,statistics:result}}
      })
      dialog.current?.close();onReturn()
    }catch(e){setProblem(e instanceof Error?e.message:'无法返回统计。')}
  }
  function click(){
    setProblem('')
    if(!active){void begin();return}
    if(missing.length){dialog.current?.showModal();return}
    void finish()
  }
  return <>
    <button className="jx-report-supplement" type="button" disabled={raw.busy||raw.saving||(active&&editing)}
      title={active&&editing?'先应用或取消当前预览':undefined} onClick={click}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={active?'m8 5-5 5 5 5M4 10h9a6 6 0 0 1 6 6v2':'M3 7V5a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Zm8.5 2v6m-3-3h6'}/>
      </svg>{active?'返回数据统计':'补充数据'}
    </button>
    {problem&&!dialog.current?.open&&<span role="alert">{problem}</span>}
    <dialog className="jx-report-fields" ref={dialog} aria-label="匹配报表字段">
      <header><h2>匹配报表字段</h2></header>
      {missing.map(f=><label key={f.key}>{f.label}<select value={choices[f.key]??''} onChange={e=>setChoices({...choices,[f.key]:e.target.value})}>
        <option value="">选择补充后的列</option>{columns.filter(c=>compatible(f.key,c)).map(c=><option key={c.key} value={c.key}>{c.label}</option>)}
      </select></label>)}
      {problem&&<p role="alert">{problem}</p>}
      <footer><button className="secondary" onClick={()=>dialog.current?.close()}>取消</button><button disabled={raw.saving||raw.busy||missing.some(f=>!choices[f.key])} onClick={()=>void finish()}>应用并返回</button></footer>
    </dialog>
  </>
}
