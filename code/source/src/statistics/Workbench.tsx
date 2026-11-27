import {useEffect,useMemo,useRef,useState} from 'react'
import {useLocation} from 'react-router-dom'
import {AccountModal} from '../account/AccountFields'
import {WorkbenchPopover} from '../cleaning/WorkbenchPopover'
import {DataPreview} from '../DataPreview'
import {initialConfig,monthOf,type Config} from './config'
import {makeReport,reportFormats,displayValue,type Column} from './report'
import {Settings,type Setting} from './Settings'
import {ResultTable} from './ResultTable'
import {Templates} from './Templates'
import type {DataVersion,SummaryState} from '../domain/project'
import type {Cell,ExportDates,TableFormat} from '../domain/spreadsheet'
import './statistics.css'

type Props={input:DataVersion;fileName:string;state:SummaryState;busy:boolean;save:(c:Config,grid:Cell[][])=>void;
 onExport:(rows:Cell[][],format:TableFormat,formats:ExportDates)=>void}
/** 直接使用项目输入版本，恢复历史配置，并将统计设置和可跨模块传递的结果一起保存。 */
export function StatisticsWorkbench({input,fileName,state,busy,save,onExport}:Props){
 const initial=useMemo(()=>{
  const c=initialConfig(input,state.config)
  if(c.date>=0){const months=new Set<string>();for(const row of input.rows.slice(1,input.footerRows?-1:undefined)){
   try{months.add(monthOf(row[c.date],input.date1904))}catch{/* 主表在实际计算时报告无效日期所在行。 */}
  }if(months.size>2)c.months=[...months].sort().slice(-2)}
  return c
 },[input,state.config])
 const c=state.config.report??initial
 const calc=useMemo(()=>{try{return {r:makeReport(input,c)}}catch(e){return {message:(e as Error).message}}},[input,c])
 const r=calc.r
 const location=useLocation()
 const [setting,settings]=useState<Setting|null>(null),[template,setTemplate]=useState<'save'|'use'|null>(location.search==='?reuse=1'?'use':null)
 const [detail,drill]=useState<{index:number;col:Column;ref:boolean}|null>(null)
 const [feedback,setFeedback]=useState(''),init=useRef(false)
 useEffect(()=>{
  if(!init.current&&!state.config.report&&!state.resultId&&!busy&&r?.visibleCount){init.current=true;save(c,r.grid)}
 },[state,busy,c,r,save])
 const apply=(next:Config)=>{const result=makeReport(input,next);save(next,result.visibleCount?result.grid:[]);setFeedback('')}
 function changeView(cross:boolean){
  if(cross&&c.column<0){settings('fields');setFeedback('交叉统计需要一个列字段。');return}
  try{apply({...c,cross,sort:null})}catch(e){setFeedback((e as Error).message)}
 }
 const statNames=input.rows[0]
 const detailIndexes=useMemo(()=>detail&&r?r.details(detail.index<0?[]:r.lines[detail.index].axis,detail.col,detail.ref):[],[detail,r])
 const numericDetail=detail&&r?(detail.index<0?r.grid.at(-1)!:r.lines[detail.index].values)[r.columns.indexOf(detail.col)]:null
 const detailRows=useMemo(()=>detail?[['源行',...input.rows[0]],...detailIndexes.map(i=>[input.sourceRows[i-1]||i+1,...input.rows[i]])]:[],[input,detail,detailIndexes])
 const ranges=c.filters.map(f=>String(statNames[f.field])+' '+f.values.slice(0,3).join('、')+(f.values.length>3?' 等 '+f.values.length+' 项':''))
 const related=detail?.col.metric==='share'?'占比分母':detail?.col.metric==='mom'?'上期明细':detail?.col.metric==='yoy'?'同期明细':''
 return <section className="card jq-workbench stat-workbench" aria-label="数据统计工作台">
 <div className="jq-bar"><div className="jq-tools"><button className="secondary" disabled={busy} onClick={()=>settings('filter')}>数据筛选 ⌄</button>{c.date>=0&&<button className="secondary" disabled={busy} onClick={()=>settings('period')}>显示期间 ⌄</button>}<button className="secondary" disabled={busy} onClick={()=>settings('fields')}>字段设置 ⌄</button></div>
 <div className="jq-more"><WorkbenchPopover label="报表模板" trigger="报表模板 ⌄" disabled={busy}>{close=><><button className="secondary" disabled={!r?.visibleCount} onClick={()=>{close();setTemplate('save')}}>保存当前报表为模板</button><button className="secondary" onClick={()=>{close();setTemplate('use')}}>使用已有模板</button></>}</WorkbenchPopover>
 <WorkbenchPopover label="导出" trigger="导出" disabled={busy||!r?.visibleCount}>{close=><>{(['xlsx','csv'] as const).map(f=><button className="secondary" key={f} onClick={()=>{close();if(r)onExport(r.grid,f,reportFormats(r))}}>导出 {f.toUpperCase()}</button>)}</>}</WorkbenchPopover></div></div>
 <div className="stat-result-head"><h2>统计结果</h2><div className="stat-switch">{['分组汇总','交叉统计'].map((v,i)=><button key={v} disabled={busy} className="secondary" aria-pressed={c.cross===!!i} onClick={()=>changeView(!!i)}>{v}</button>)}</div></div>
 {(calc.message||feedback)&&<p role="alert">{calc.message||feedback}</p>}
 {r&&<><div className="stat-metrics">{[[c.amount>=0?'金额合计':'分组数量',c.amount>=0?r.sum.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}):r.lines.length],['记录条数',r.visibleCount],...(c.distinct>=0?[[String(statNames[c.distinct])+'去重数',r.distinctCount]]:[])].map(([k,v])=><div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
 <div className="stat-range">参与计算 {r.poolCount} 条 / 当前展示 {r.visibleCount} 条{c.date>=0&&<span>显示期间 {c.months?.join('、')??'全部月份'}</span>}{ranges.length>0&&<span>{ranges.join(' / ')}</span>}</div>
 {r.visibleCount?<ResultTable report={r} config={c} apply={apply} settings={settings} drill={(index,col)=>drill({index,col,ref:false})}/>:<p>当前范围没有可展示的记录。</p>}</>}
 {setting!==null&&<Settings input={input} config={c} mode={setting} close={()=>settings(null)} apply={apply}/>}
 {template&&<Templates mode={template} config={c} input={input} fileName={fileName} close={()=>setTemplate(null)}/>}
 {detail&&r&&<AccountModal title="核对明细" close={()=>drill(null)} busy={false} className="stat-dialog stat-detail"><p>{detail.index<0?'合计':r.lines[detail.index].axis.map(a=>a[1]).join(' / ')} · {detail.col.title} <strong>{displayValue(numericDetail??null,detail.col)}</strong></p>
 <div className="stat-switch"><button className="secondary" aria-pressed={!detail.ref} onClick={()=>drill({...detail,ref:false})}>本期明细</button>{related&&<button className="secondary" aria-pressed={detail.ref} onClick={()=>drill({...detail,ref:true})}>{related}</button>}</div>
 <DataPreview key={String(detail.ref)} rows={detailRows}/><footer><button onClick={()=>drill(null)}>完成</button></footer></AccountModal>}
 </section>
}
