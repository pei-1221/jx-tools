import {useEffect,useMemo,useRef,useState} from 'react'
import {useAccount} from '../account/context'
import {loadProject,reuseTemplates} from '../domain/local-project'
import {saveGuestTemplate} from '../membership/guest-save'
import {cleaningTemplate} from '../membership/reuse-data'
import type {DataVersion} from '../domain/project'
import {queryHistory,type Grid,type Query} from './table-query'
import {applyPaid,portableSteps,previewPrefix,resumePayment,stepDetail,stepName,type RecordedStep,type Choices} from './cleaning-plan-run'
import './cleaning-plans.css'

type Props={input:DataVersion;current:Grid;steps:RecordedStep[];sheets:DataVersion[];batch:string;fileName:string;bytes?:Uint8Array;disabled:boolean;commit:(steps:Query[],grid:Grid)=>Promise<void>;display?:(row:number,column:number,value:Grid['rows'][number][number])=>string|undefined}
const messageOf=(e:unknown)=> e instanceof Error?e.message:'操作失败，请重试。'
const loginIntent='jx-cleaning-open-reuse'

/** 工具栏及两个弹窗仅在数据清洗工作台实例内渲染。 */
export function CleaningPlans({input,current,steps,sheets,batch,fileName,bytes,disabled,commit,display}:Props){
  const {user,space,loginToContinue}=useAccount()
  const [mode,view]=useState<'save'|'reuse'|null>(null),[plans,setPlans]=useState<Record<string,Query[]>>({})
  const [name,setName]=useState(''),[chosen,choose]=useState(''),[cut,selectStep]=useState(0),[page,setPage]=useState(0)
  const [notice,report]=useState(''),[working,work]=useState(false),[loading,load]=useState(false),[confirmDelete,askDelete]=useState(false)
  const [keepAll,setKeepAll]=useState(false),[choices,setChoices]=useState<Choices>(new Map())
  const [focused,focusIssue]=useState(''),[editing,setEditing]=useState(false),[draft,setDraft]=useState(''),[editError,setEditError]=useState('')
  function resetReview(){setKeepAll(false);setChoices(new Map());focusIssue('');setEditing(false);setEditError('')}
  const modal=useRef<HTMLDialogElement>(null),active=useRef(true),lock=useRef(false)
  const saved=Object.hasOwn(plans,chosen)?plans[chosen]:undefined
  const selected=Math.min(cut,saved?.length??0)
  const launched=useRef(false)
  useEffect(()=>{active.current=true;return ()=>{active.current=false}},[])
  useEffect(()=>{
    if(launched.current||!user)return
    launched.current=true
    if(sessionStorage.getItem(loginIntent)===fileName){
      sessionStorage.removeItem(loginIntent);view('reuse')
    }else if(location.hash.split('?')[1]==='reuse=1')view('reuse')
  },[user,fileName])
  useEffect(()=>{
    let live=true
    resumePayment(space,steps).catch(()=>{if(live)report('结果已保存，权益待核对。请重试结算。')})
    return ()=>{live=false}
  },[space,steps])
  useEffect(()=>{
    const node=modal.current
    if(!mode||!node)return
    node.showModal()
    return ()=>node.close()
  },[mode])
  useEffect(()=>{
    if(mode!=='reuse'||!user)return
    let live=true;load(true)
    reuseTemplates<Query[]>(space,'cleaning').then(values=>{
      if(!live)return
      const first=Object.keys(values)[0]||''
      setPlans(values);choose(first);selectStep(values[first]?.length??0);setPage(0)
    }).catch(e=>{if(live)report(messageOf(e))}).finally(()=>{if(live)load(false)})
    return ()=>{live=false}
  },[mode,space,user])
  const preview=useMemo(()=>previewPrefix(current,mode==='reuse'&&saved?saved:[],mode==='reuse'?selected:0,input,sheets,steps.length,choices),[current,mode,saved,selected,input,sheets,steps.length,choices])
  const {before,after,issues}=preview
  const pending=issues.find(issue=>!choices.has(issue.key))
  const issue=issues.find(item=>item.key===focused)??pending??issues[0]
  const issueIndex=issue?issues.indexOf(issue):-1
  const unresolved=!keepAll&&!!pending
  function selectIssue(index:number){
    const next=issues[index]
    if(next){focusIssue(next.key);setEditing(false);setEditError('')}
  }
  useEffect(()=>{
    if(!issue)return
    const row=after.sourceRows.findIndex((id,i)=>issue.groupKey?after.groupKeys?.[i]===issue.groupKey:(id||-(i+1))===issue.id)
    if(row>=0)setPage(Math.floor(row/12))
  },[issue?.key,selected])
  function decide(value?:string){
    if(!issue||!saved)return
    const updated=new Map(choices)
    updated.set(issue.key,{id:issue.id,original:issue.original,groupKey:issue.groupKey,...(value!==undefined&&{value})})
    if(value!==undefined){
      if(!value.trim()){setEditError('请输入修正值。');return}
      const trial=previewPrefix(current,saved,issue.step,input,sheets,steps.length,updated)
      if(trial.failed){setEditError(trial.error);return}
    }
    setChoices(updated);setEditing(false);setEditError('');focusIssue('')
  }
  const markedCells=useMemo(()=>{
    const keys=new Set<string>()
    for(const item of issues){
      if(item.sourceColumn>=0)keys.add(JSON.stringify([item.groupKey??item.id,item.sourceColumn]))
      else if(item.step===selected)keys.add(JSON.stringify([item.groupKey??item.id,item.field]))
    }
    return keys
  },[issues,selected])
  const changed=useMemo(()=>{
    if(mode!=='reuse'||!selected||before===after)return ()=>false
    const keyed=new Map<string,Grid['rows'][number]>()
    before.sourceRows.forEach((r,i)=>keyed.set(JSON.stringify([r,before.groupKeys?.[i]]),before.rows[i+1]))
    const cols=after.headers.map(h=>before.headers.indexOf(h))
    return (r:number,c:number)=>{const original=keyed.get(JSON.stringify([after.sourceRows[r-1],after.groupKeys?.[r-1]]));return !original||cols[c]<0||original[cols[c]]!==after.rows[r][c]}
  },[mode,selected,before,after])
  const dates=useMemo(()=>new Map(mode==='reuse'?after.dateCells?.map(([r,c,,v])=>[r+':'+c,v]):[]),[after,mode])
  const rows=after.rows.length-1, pages=Math.max(1,Math.ceil(rows/12)), start=Math.min(page,pages-1)*12+1
  const duplicate=useMemo(()=>{
    const q=saved?.[selected-1]
    if(!q||preview.failed||q.action!=='distinct'||before.rows.length<=after.rows.length)return ''
    const col=before.headers.indexOf(q.columns[0]),counts=new Map<unknown,number>()
    for(const row of before.rows.slice(1))counts.set(row[col],(counts.get(row[col])??0)+1)
    for(const [value,count] of counts)if(count>1)return q.columns[0]+' '+String(value??'（空）')+' 出现 '+count+' 次。'
    return ''
  },[saved,selected,preview.failed,before,after])
  function close(){if(!lock.current){view(null);askDelete(false);report('')}}
  function open(next:'save'|'reuse'){resetReview();report('');setName('');askDelete(false);view(next)}
  async function run(operation:()=>Promise<void>){
    if(lock.current)return
    lock.current=true;work(true);report('')
    try{await operation()}catch(e){if(active.current)report(messageOf(e))}
    finally{lock.current=false;if(active.current)work(false)}
  }
  async function save(){
    const key=name.trim();if(!key)throw Error('请输入方案名称。')
    const value=portableSteps(cleaningTemplate(steps,sheets))
    if(!user){
      view(null)
      const target=await loginToContinue()
      if(!target)return
      await saveGuestTemplate(target,'cleaning',key,value)
    }else await reuseTemplates(space,'cleaning',{name:key,value})
    if(active.current){view(null);report('方案已保存：'+key)}
  }
  async function loginForReuse(){
    view(null);sessionStorage.setItem(loginIntent,fileName)
    const target=await loginToContinue()
    if(!target){sessionStorage.removeItem(loginIntent);return}
    if(active.current){sessionStorage.removeItem(loginIntent);view('reuse')}
  }
  function chooseStep(n:number){selectStep(n);focusIssue('');setEditing(false);setEditError('');setPage(0);report('');askDelete(false)}
  async function remove(){
    const values=await reuseTemplates<Query[]>(space,'cleaning',{name:chosen,expected:saved})
    const first=Object.keys(values)[0]||''
    resetReview();setPlans(values);choose(first);chooseStep(values[first]?.length??0)
  }
  async function apply(){
    if(!saved||!selected||disabled||preview.failed||unresolved||editing)throw Error('请重新选择可以执行的步骤。')
    const list=portableSteps(preview.mapped)
    const related=JSON.stringify(list.filter(q=>q.action==='tables').map(q=>[q.sheet]))
    await applyPaid(space,batch,related,bytes,()=>active.current,async token=>{
      const writeId=crypto.randomUUID()
      const complete:RecordedStep[]=[...steps,...list]
      complete[complete.length-1]={...complete[complete.length-1],cleaningApplyReceipt:token,cleaningApplyWrite:writeId}
      await commit(complete,after)
      // 旧工作台将写入错误显示在项目区，必须核实这一次写入才可结算。
      const project=await loadProject(undefined,space)
      const version=project&&'versions' in project?project.versions.find(v=>v.id===project.modules.cleaning.resultId):undefined
      const history=queryHistory(version) as RecordedStep[]|undefined
      if(history?.at(-1)?.cleaningApplyWrite!==writeId)throw Error('项目保存失败，请重试。')
    })
    window.dispatchEvent(new Event('jx-cleaning-applied'))
    if(active.current){view(null);report('已应用前 '+selected+' 步')}
  }
  function drag(e:React.PointerEvent<HTMLHeadingElement>){
    const d=modal.current;if(!d||e.button!==0)return
    const r=d.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top
    const title=e.currentTarget;title.setPointerCapture(e.pointerId)
    const move=(ev:PointerEvent)=>{d.style.margin='0';d.style.left=Math.max(0,Math.min(innerWidth-r.width,ev.clientX-x))+'px';d.style.top=Math.max(0,Math.min(innerHeight-r.height,ev.clientY-y))+'px'}
    const end=()=>{title.removeEventListener('pointermove',move);title.removeEventListener('lostpointercapture',end)}
    title.addEventListener('pointermove',move);title.addEventListener('lostpointercapture',end)
  }
  useEffect(()=>{
    if(mode||!notice||notice.includes('权益待核对'))return
    const timer=setTimeout(()=>report(''),4500)
    return ()=>clearTimeout(timer)
  },[notice,mode])
  const status=notice&&<div className="jx-plan-message" role="status">{notice} {notice.includes('权益待核对')&&<button type="button" onClick={()=>void run(()=>resumePayment(space,steps))}>重试结算</button>}</div>
  return <>
    <button type="button" className="secondary" disabled={disabled||!steps.length||working} onClick={()=>open('save')}>保存方案</button>
    <button type="button" className="secondary" disabled={disabled||working} onClick={()=>open('reuse')}>复用方案</button>
    {!mode&&status}
    {mode&&<dialog ref={modal} className={'jx-clean-plan '+(mode==='reuse'?'jx-plan-wide':'')} aria-labelledby="jx-clean-plan-title" onCancel={e=>{e.preventDefault();close()}}>
      <header><h2 id="jx-clean-plan-title" onPointerDown={drag}>{mode==='save'?'保存方案':'复用方案'}</h2><button type="button" className="jx-plan-x" aria-label="关闭" disabled={working} onClick={close}>×</button></header>
      {mode==='save'?<>
        <label htmlFor="jx-plan-name">方案名称</label><input id="jx-plan-name" autoFocus maxLength={60} value={name} onChange={e=>setName(e.target.value)} disabled={working}/>
        <h3>清洗步骤 <small>{steps.length} 步</small></h3>
        <ol className="jx-plan-list">{steps.map((q,i)=><li key={i}><b>{stepName(q)}</b><small>{stepDetail(q)}</small></li>)}</ol>
        {status}<footer><button className="secondary" disabled={working} onClick={close}>取消</button><button disabled={working||!name.trim()} onClick={()=>void run(save)}>保存</button></footer>
      </>:<>
        <p className="jx-plan-file">当前文件　{fileName}</p>
        {!user?<button onClick={()=>void run(loginForReuse)}>登录使用</button>:loading?<p role="status">正在读取方案…</p>:!saved?<p role="status">暂无清洗方案</p>:<>
          <div className="jx-plan-choose"><label htmlFor="jx-plan-choice">选择方案</label><select id="jx-plan-choice" value={chosen} disabled={working} onChange={e=>{resetReview();choose(e.target.value);chooseStep(plans[e.target.value].length)}}>{Object.keys(plans).map(k=><option key={k}>{k}</option>)}</select>
          <button className="jx-plan-quiet" disabled={working} onClick={()=>askDelete(!confirmDelete)}>删除方案</button>
          <label className="jx-reuse-bulk"><input type="checkbox" checked={keepAll} disabled={working} onChange={e=>setKeepAll(e.target.checked)}/>本次异常值全部保留原值</label></div>
          {confirmDelete&&<div className="jx-plan-confirm">删除「{chosen}」？ <button className="secondary" onClick={()=>askDelete(false)}>取消删除</button><button disabled={working} onClick={()=>void run(remove)}>确认删除</button></div>}
          <div className="jx-plan-layout"><section className="jx-plan-side"><div className="jx-plan-head"><h3>清洗步骤</h3><small>共 {saved.length} 步</small></div>
          <button className="jx-plan-step" aria-pressed={selected===0} disabled={working} onClick={()=>chooseStep(0)}>原始数据</button>
          {saved.map((q,i)=><button key={i} className="jx-plan-step" aria-pressed={selected===i+1} disabled={working} onClick={()=>chooseStep(i+1)}><span className="jx-plan-index">{i+1}</span><span><b>{stepName(q)}</b><small>{stepDetail(q)}</small></span></button>)}</section>
          <section className="jx-plan-results"><h3>{selected?'第 '+selected+' 步执行后':'原始数据'}</h3>
          {issue&&<div className="jx-reuse-review" aria-label="异常核对">
            <div className="jx-reuse-warning"><span>{issue.step!==selected?'第 '+issue.step+' 步 · ':''}{issue.id>0?'原表第 '+(issue.id+(input.sheetStartRow??1)-1):'结果第 '+(issue.row+1)} 行 · {issue.field}　{issue.reason}</span>
            {issues.length>1&&<span><button aria-label="上一处异常" disabled={working||issueIndex===0} onClick={()=>selectIssue(issueIndex-1)}>‹</button> {issueIndex+1}/{issues.length} <button aria-label="下一处异常" disabled={working||issueIndex+1===issues.length} onClick={()=>selectIssue(issueIndex+1)}>›</button></span>}</div>
            <div className="jx-reuse-actions"><span>{String(issue.original??'')||'（空值）'}</span>
            {editing?<><input aria-label="修正值" autoFocus value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')decide(draft)}}/><button className="secondary" onClick={()=>decide(draft)}>确认修正</button><button className="secondary" onClick={()=>{setEditing(false);setEditError('')}}>取消修正</button></>:<>
            <button className="secondary" disabled={working||(choices.get(issue.key)?.value===undefined&&(choices.has(issue.key)||keepAll))} onClick={()=>decide()}>{(keepAll||choices.has(issue.key))&&choices.get(issue.key)?.value===undefined?'已保留原值':'保留原值'}</button>
            <button className="secondary" disabled={working} onClick={()=>{setDraft(choices.get(issue.key)?.value??String(issue.original??''));setEditing(true);setEditError('')}}>{choices.get(issue.key)?.value!==undefined?'重新修正':'编辑修正'}</button></>}</div>
            {editing&&editError&&<p role="alert">{editError}</p>}
          </div>}
          {preview.failed?<p role="alert">{preview.error}</p>:<><div className="jx-plan-head"><small>{selected?stepName(saved[selected-1]):'当前表格' }{selected&&before.rows.length>after.rows.length?'，移除 '+(before.rows.length-after.rows.length)+' 行':''}</small><small>{before.rows.length-1} 行 → {rows} 行</small></div>
          <div className="jx-plan-table"><table><thead><tr>{issues.length>0&&<th>原表行号</th>}{after.headers.map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>{after.rows.slice(start,start+12).map((row,i)=><tr key={i}>{issues.length>0&&<td>{after.sourceRows[start+i-1]>0?after.sourceRows[start+i-1]+(input.sheetStartRow??1)-1:'—'}</td>}{after.headers.map((_,c)=>{
            const r=i+start,value=row[c]??null
            const source=after.sourceColumns?.[c]??c
            const marked=markedCells.size>0&&markedCells.has(JSON.stringify([after.groupKeys?.[r-1]??(after.sourceRows[r-1]||-r),source>=0?source:after.headers[c]]))
            return <td key={c} data-review={marked||undefined} data-changed={selected>0&&changed(r,c)||undefined}>{dates.get(r+':'+c)??display?.(after.sourceRows[r-1],after.sourceColumns?.[c]??c,value)??String(value??'')}</td>
          })}</tr>)}</tbody></table></div>{duplicate&&<small>{duplicate}</small>}
          {pages>1&&<div className="jx-plan-pages"><button className="secondary" disabled={page===0} onClick={()=>setPage(page-1)}>上一页</button>{page+1} / {pages}<button className="secondary" disabled={page+1>=pages} onClick={()=>setPage(page+1)}>下一页</button></div>}</>}
          </section></div></>}
        {status}<footer><button className="secondary" disabled={working} onClick={close}>取消</button>{user&&saved&&<button disabled={working||disabled||loading||selected===0||!!preview.failed||unresolved||editing||confirmDelete} onClick={()=>void run(apply)}>应用前 {selected} 步</button>}</footer>
      </>}
    </dialog>}
  </>
}
