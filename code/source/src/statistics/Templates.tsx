import {useEffect,useRef,useState} from 'react'
import {DataPreview} from '../DataPreview'
import type {Cell} from '../domain/spreadsheet'
import {Link} from 'react-router-dom'
import {AccountModal,useSubmit} from '../account/AccountFields'
import {accountsEnabled,request} from '../account/client'
import {useAccount} from '../account/context'
import type {Balance} from '../../server/user-account/member-catalog'
import {reuseTemplates} from '../domain/local-project'
import {limits,checkFileSize} from '../domain/resource-limits'
import type {DataVersion} from '../domain/project'
import {dataTask} from '../workers/client'
import {saveDownload} from '../project-ui/file-downloads'
import {claimReuse} from '../membership/claim-reuse'
import {captureTemplate,type StatTemplate} from './template'
import {type Config} from './config'

type InputFile={id:string;name:string;sheets:DataVersion[];selected:number}
type Output={name:string;bytes:Uint8Array;preview:Cell[][];count:number}
type Props={mode:'save'|'use';input:DataVersion;fileName:string;config:Config;close:()=>void}
/** 生成稳定的数据指纹。表名及调整后的数据一并参与幂等判定，后台只接收最终摘要。 */
async function digest(bytes:Uint8Array){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',Uint8Array.from(bytes))),v=>v.toString(16).padStart(2,'0')).join('')}
/** 模板仅在当前账号的本机保存。所有结果准备完成后才提交同一批次的权益结算。 */
export function Templates({mode,input,fileName,config,close}:Props){
 const {user,space,login}=useAccount(),submit=useSubmit()
 const [list,setList]=useState<Record<string,StatTemplate>>({}),[chosen,choose]=useState<string[]>([]),[name,setName]=useState('')
 const [files,setFiles]=useState<InputFile[]>([{id:'current',name:fileName,sheets:[input],selected:0}]),[selected,select]=useState(['current'])
 const [balance,setBalance]=useState<Balance>(),[notice,setNotice]=useState(''),[output,setOutput]=useState<Output[]>([])
 const active=useRef(false),field=useRef<HTMLInputElement>(null)
 useEffect(()=>{active.current=true;let valid=true
  if(user)Promise.all([reuseTemplates<StatTemplate>(space,'statistics'),request<Balance>('membership')]).then(([saved,rights])=>{if(valid){setList(saved);choose(Object.keys(saved).slice(0,1));setBalance(rights)}}).catch(e=>{if(valid)setNotice(e.message)})
  return ()=>{valid=false;active.current=false}
 },[user,space])
 const toggle=(items:string[],value:string)=>items.includes(value)?items.filter(x=>x!==value):[...items,value]
 async function loadFiles(incoming:File[]){
  const existing=files.reduce((n,f)=>n+f.sheets.reduce((s,v)=>s+v.rows.length*(v.rows[0]?.length??0),0),0)
  let cells=existing
  if(incoming.reduce((n,f)=>n+f.size,0)>limits.inflatedBytes)throw Error('本批文件过大，请分批添加。')
  const added:InputFile[]=[]
  for(const f of incoming){
   checkFileSize(f.size)
   const project=await dataTask('create',{file:f,tool:'statistics'}),id=await digest(project.bytes)
   if([...files,...added].some(v=>v.id===id))continue
   cells+=project.versions.reduce((n,v)=>n+v.rows.length*(v.rows[0]?.length??0),0)
   if(cells>limits.cells)throw Error('所选文件合计超过 200 万个单元格，请分批处理。')
   added.push({id,name:f.name,sheets:project.versions,selected:0})
  }
  if(active.current){setFiles([...files,...added]);select([...selected,...added.map(f=>f.id)])}
 }
 async function generate(){
  const sources=files.filter(f=>selected.includes(f.id)),templates=Object.entries(list).filter(([n])=>chosen.includes(n)).sort(([a],[b])=>a.localeCompare(b))
  const sourcesWithHash=await Promise.all(sources.map(async f=>{
   const sheet=f.sheets[f.selected]
   const signature=await digest(new TextEncoder().encode(JSON.stringify([sheet.rows,sheet.date1904, sheet.footerRows??0])))
   return {f,sheet,signature}
  }))
  const manifest=sourcesWithHash.map(s=>[s.sheet.sheetName,s.signature]).sort()
  const {value,result,alreadySettled}=await claimReuse('statistics','报表模板',JSON.stringify(templates),new TextEncoder().encode(JSON.stringify(manifest)),space,()=>active.current,async()=>{
   const outputs:Output[]=[];let cells=0
   for(const {f,sheet} of sourcesWithHash)for(const [title,template] of templates){
    if(!active.current)throw Error('已取消本次任务。')
    try{const item=await dataTask('statisticsFile',{sheet,template,remaining:limits.cells-cells});cells+=item.cells
     outputs.push({...item,name:f.name.replace(/\.[^.]+$/,'')+'-'+sheet.sheetName+'-'+title+'.xlsx'})
    }catch(e){throw Error(f.name+' / '+title+'：'+(e as Error).message,{cause:e})}
   }
   return outputs
  })
  if(active.current){setOutput(value);setNotice(alreadySettled?'已重新领取，本次未重复扣次。':result.source==='trial'?'已使用数据统计的 1 次试用。':'已使用会员权益。')
   if(balance&&result.source==='trial')setBalance({...balance,trial:{...balance.trial,statistics:0}})}
 }
 const member=balance&&Math.max(balance.memberUntil,balance.moduleUntil.statistics)>Date.now(),count=selected.length*chosen.length
 const error=submit.error||notice
 return <AccountModal title={output.length?'已生成 '+output.length+' 张报表':mode==='save'?'保存当前报表为模板':'使用已有模板'} busy={submit.busy} close={close} className="stat-dialog stat-template">
 {!user?<><p>{accountsEnabled?'登录后可保存报表模板。新账号可免费试用数据统计 1 次。':'当前环境未连接账号服务。手动统计和导出可直接使用。'}</p>{accountsEnabled&&<button onClick={()=>{close();login()}}>登录</button>}</>:output.length?<><ul>{output.map((o,i)=><li key={i}><details open={i===0||undefined}><summary>{o.name}</summary><p>共 {o.count} 组{o.count>20?'，预览前 20 组':''}</p><DataPreview rows={o.preview} caption={false}/></details><button className="secondary" onClick={()=>saveDownload(new Blob([Uint8Array.from(o.bytes)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),o.name)}>下载 XLSX</button></li>)}</ul><footer><button className="secondary" onClick={()=>{setOutput([]);setNotice('')}}>返回选择</button><button onClick={close}>完成</button></footer></>:mode==='save'?<>
 <label>模板名称<input maxLength={60} placeholder="例如：每月部门费用汇总" value={name} onChange={e=>setName(e.target.value)}/></label>
 <footer><button className="secondary" disabled={submit.busy} onClick={close}>取消</button><button disabled={submit.busy||!name.trim()} onClick={()=>void submit.run(async()=>{await reuseTemplates(space,'statistics',{name:name.trim(),value:captureTemplate(input,config)});if(active.current)close()})}>保存模板</button></footer></>:<>
 <fieldset disabled={submit.busy}><legend>选择报表模板</legend>{Object.keys(list).length?<div className="stat-choices">{Object.keys(list).map(n=><label key={n}><input type="checkbox" checked={chosen.includes(n)} onChange={()=>choose(toggle(chosen,n))}/>{n}</label>)}</div>:<p>尚无模板。先打开「报表模板」，选择「保存当前报表为模板」。</p>}</fieldset>
 <fieldset disabled={submit.busy}><legend>选择数据文件</legend>{files.map(f=><div className="stat-source" key={f.id}><label><input type="checkbox" checked={selected.includes(f.id)} onChange={()=>select(toggle(selected,f.id))}/>{f.name}</label>{f.sheets.length>1?<select aria-label={f.name+'工作表'} value={f.selected} onChange={e=>setFiles(files.map(v=>v===f?{...f,selected:Number(e.target.value)}:v))}>{f.sheets.map((s,i)=><option key={i} value={i}>{s.sheetName}</option>)}</select>:<small>{f.sheets[0].sheetName}</small>}</div>)}
 <input ref={field} type="file" hidden multiple accept=".csv,.xls,.xlsx" onChange={e=>{const batch=Array.from(e.target.files??[]);e.target.value='';void submit.run(()=>loadFiles(batch))}}/><button className="secondary" onClick={()=>field.current?.click()}>添加文件</button></fieldset>
 <p>{chosen.length} 个模板 × {selected.length} 个文件，共生成 {count} 张报表</p>
 <p>{member?'会员有效，复用不限次。':balance?.trial.statistics?'剩余 1 次试用，本批报表全部生成成功后使用。':balance?'试用已用完。原任务可重新领取，统计月卡 19.9 元／30 天。':'正在查询试用和会员权益。'} <Link to="/services">查看会员权益</Link></p>
 <footer><button className="secondary" disabled={submit.busy} onClick={close}>取消</button><button disabled={submit.busy||!count||!balance} onClick={()=>void submit.run(generate)}>{submit.busy?'处理中…':!member&&balance?.trial.statistics?'使用试用并生成':'生成报表'}</button></footer></>}
 {error&&<p role="status">{error}</p>}</AccountModal>
}
