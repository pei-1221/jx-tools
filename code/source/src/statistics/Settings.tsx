import {useMemo,useState} from 'react'
import {AccountModal} from '../account/AccountFields'
import {labels,validateConfig,type Config,type Metric,type Sheet} from './config'
import {fieldValue} from './report'
export type Setting='fields'|'period'|'filter'|number
/** 以现有配置的副本编辑，退出弹窗时丢弃未应用的更改。 */
export function Settings({input,config,mode,close,apply}:{input:Sheet;config:Config;mode:Setting;close:()=>void;apply:(c:Config)=>void}){
 const [draft,set]=useState(config),[field,setField]=useState(typeof mode==='number'?mode:mode==='period'?config.date:config.rows[0])
 const [query,search]=useState(''),[limit,more]=useState(80),[error,setError]=useState('')
 const heads=input.rows[0].map((v,i)=>String(v??'')||'第 '+(i+1)+' 列')
 const patch=(x:Partial<Config>)=>set({...draft,...x})
 function selectField(label:string,k:'column'|'date'|'amount'|'distinct'){
  return <label>{label}<select value={draft[k]} onChange={e=>{const v=Number(e.target.value);patch({[k]:v,...(k==='column'&&v<0?{cross:false}:{}),...(k==='date'&&v!==draft.date?{months:null,filters:draft.filters.filter(f=>f.field!==draft.date&&f.field!==v)}:{})})}}>
   <option value={-1}>未选择</option>{heads.map((h,i)=><option key={i} value={i} disabled={k==='column'&&draft.rows.includes(i)}>{h}</option>)}</select></label>
 }
 const values=useMemo(()=>{
  if(mode==='fields'||field<0)return []
  const set=new Set<string>()
  for(let i=1;i<input.rows.length-(input.footerRows??0);i++){
   if(input.rows[i].every(v=>v===null||v===''))continue
   try{const v=fieldValue(input,i,field,config.date);if(mode!=='period'||!config.filters.some(f=>f.field===field&&!f.values.includes(v)))set.add(v)}catch{/* 无效日期由主表提供行号。 */}
  }
  return [...set].sort()
 },[input,config,field,mode])
 const selected=(mode==='period'?draft.months:draft.filters.find(f=>f.field===field)?.values)??values
 const filtered=values.filter(v=>v.includes(query))
 function choose(values:string[]|null){
  if(mode==='period')patch({months:values})
  else patch({filters:[...draft.filters.filter(f=>f.field!==field),...(values?[{field,values}]:[])]})
 }
 function toggle<T>(items:T[],item:T){return items.includes(item)?items.filter(v=>v!==item):[...items,item]}
 const title=mode==='fields'?'字段设置':mode==='period'?'显示期间':mode==='filter'?'数据筛选':'筛选'+heads[field]
 return <AccountModal title={title} close={close} busy={false} className="stat-dialog">
 {mode==='fields'?<>
  <fieldset><legend>行字段</legend><div className="stat-choices">{heads.map((h,i)=><label key={i}><input type="checkbox" checked={draft.rows.includes(i)} onChange={()=>{const chosen=toggle(draft.rows,i);patch({rows:chosen,...(chosen.includes(draft.column)?{column:-1,cross:false}:{})})}}/>{h}</label>)}</div></fieldset>
  <div className="stat-inputs">{selectField('列字段','column')}{selectField('金额字段','amount')}{selectField('日期字段（按月）','date')}{selectField('去重字段','distinct')}</div>
  <fieldset><legend>统计指标</legend><div className="stat-choices">{(Object.keys(labels) as Metric[]).map(m=><label key={m}><input type="checkbox" checked={draft.metrics.includes(m)} onChange={()=>patch({metrics:toggle(draft.metrics,m)})}/>{labels[m]}</label>)}</div></fieldset>
  {draft.metrics.includes('share')&&<label>金额占比<select value={draft.basis} onChange={e=>patch({basis:e.target.value as Config['basis']})}><option value="column">占列合计</option><option value="row">占行合计</option><option value="all">占总计</option></select></label>}
 </>:<>
 {mode==='filter'&&<label>筛选字段<select value={field} onChange={e=>{setField(Number(e.target.value));search('');more(80)}}>{heads.map((h,i)=><option key={i} value={i}>{h}</option>)}</select></label>}
 {mode==='period'&&<p>选择要展示和导出的月份。对比期从参与计算的数据中读取。</p>}
 {values.length>12&&<input aria-label="搜索值" placeholder="搜索值" value={query} onChange={e=>{search(e.target.value);more(80)}}/>}
 <div className="stat-selection"><button className="secondary" onClick={()=>choose(null)}>全选</button><button className="secondary" onClick={()=>choose([])}>清空</button></div>
 <div className="stat-choices">{filtered.slice(0,limit).map(v=><label key={v}><input type="checkbox" checked={selected.includes(v)} onChange={()=>choose(toggle(selected,v))}/>{v||'（空白）'}</label>)}</div>
 {filtered.length>limit&&<button className="secondary" onClick={()=>more(limit+80)}>显示更多</button>}
 </>}
 {error&&<p role="alert">{error}</p>}
 <footer><button className="secondary" onClick={close}>取消</button><button onClick={()=>{try{if(mode!=='fields'&&!selected.length)throw Error('请至少选择一项。');validateConfig(draft,heads.length);apply(draft);close()}catch(e){setError((e as Error).message)}}}>应用</button></footer></AccountModal>
}
