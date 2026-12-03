import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { refreshPublishedHelp, usePublishedHelp } from '../help-admin/published-help'
import { statisticsTour } from './content'

const memoryKey = 'jx:statistics:tour:v1'
function firstVisit() {
  try { return !localStorage.getItem(memoryKey) && !localStorage.getItem('jx:guide:v1:statistics') } catch { return false }
}
function locate(target: string) {
  const frame = document.querySelector<HTMLIFrameElement>('iframe[title="数据统计工作台"]')
  const doc = frame?.contentDocument
  const visible = (root: Document | undefined | null, selectors: string) => Array.from(root?.querySelectorAll<HTMLElement>(selectors) ?? []).find(el=>el.getClientRects().length>0)
  if (doc?.querySelector('dialog[open]') || document.querySelector('dialog[open]')) return
  if (target === 'file' || target === 'source') {
    const node=visible(document,target==='file'?'.project-import-zone button,.project-source-actions > button':'.project-source-version,.project-header-picker')
    if(node) return { node, frame:null }
  }
  const selector: Record<string,string> = {fields:'#fieldsBtn',period:'#periodBtn',cross:'#crossBtn',export:'#export'}
  const panel=doc?.querySelector<HTMLElement>('#statPanel:not([hidden])')
  if ((target==='period' && panel?.querySelector('[name=shown]')) || (target==='fields' && panel?.querySelector('[name=row]'))) return {node:panel!,frame}
  const node=selector[target] && visible(doc,selector[target])
  if(node) return {node,frame}
}
type Position={x:number;y:number;width:number;height:number;maxHeight:number;left:number;top:number;above:boolean;arrow:number}
export function StatisticsTour({ready,loaded}:{ready:boolean;loaded:boolean}) {
  const [index,setIndex]=useState<number|null>(()=>firstVisit()?0:null)
  const [pos,setPos]=useState<Position|null>(null)
  const wasLoaded=useRef(false)
  const card=useRef<HTMLDivElement>(null)
  const published=usePublishedHelp('statisticsTour')
  const doc=published?.document ?? statisticsTour
  const steps=doc.categories.flatMap(c=>doc.articles.filter(a=>a.categoryId===c.id))
  const current=steps[Math.min(index??0,steps.length-1)]
  const target=current.steps[0]?.target || 'file'
  const {search}=useLocation(),navigate=useNavigate()
  useEffect(()=>{
    const start=()=>{void refreshPublishedHelp('statisticsTour');setIndex(0)}
    window.addEventListener('jx-statistics-tour',start)
    if(new URLSearchParams(search).get('guide')==='statistics'){start();void navigate('/statistics',{replace:true})}
    else void refreshPublishedHelp('statisticsTour')
    return ()=>window.removeEventListener('jx-statistics-tour',start)
  },[search,navigate])
  useEffect(()=>{
    if(!ready || index===null) return
    let raf=0, observedDoc:Document|null=null, last:Element|null=null
    const frame=document.querySelector<HTMLIFrameElement>('iframe[title="数据统计工作台"]')
    const schedule=()=>{if(!raf)raf=requestAnimationFrame(place)}
    const observer=new MutationObserver(schedule)
    const resize=new ResizeObserver(schedule)
    function place(){
      raf=0
      if(frame?.contentDocument && frame.contentDocument!==observedDoc){observedDoc=frame.contentDocument;observer.observe(observedDoc,{subtree:true,childList:true,attributes:true,attributeFilter:['open','hidden','class']})}
      const found=locate(loaded?target:'file')
      if(!found){setPos(null);return}
      if(last!==found.node){last=found.node;resize.observe(last);found.node.scrollIntoView({block:'nearest',inline:'nearest'})}
      const r=found.node.getBoundingClientRect(),offset=found.frame?.getBoundingClientRect()
      const x=r.x+(offset?.x??0),y=r.y+(offset?.y??0),gap=12,w=Math.min(innerWidth-24,405),h=card.current?.offsetHeight??205
      const left=Math.max(12,Math.min(innerWidth-w-12,x+r.width-w))
      const above=y+r.height+gap+h>innerHeight-8 && y>innerHeight-y-r.height
      const roomAbove=y-gap-6,roomBelow=innerHeight-y-r.height-gap-6
      const maxHeight=Math.max(70,above?roomAbove:roomBelow)
      const top=above?Math.max(4,y-gap-Math.min(h,maxHeight)):y+r.height+gap
      const next={x:x-3,y:y-3,width:r.width+6,height:r.height+6,maxHeight,left,top,above,arrow:Math.min(left+w-17,Math.max(left+17,x+Math.min(r.width-12,r.width*.88)))}
      setPos(old=>old && Object.keys(next).every(k=>old[k as keyof Position]===next[k as keyof Position])?old:next)
      if(card.current)resize.observe(card.current)
    }
    const root=document.querySelector('.app-frame')
    if(root)observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['open','hidden']})
    document.querySelectorAll('dialog.attendance-help').forEach(d=>observer.observe(d,{attributes:true,attributeFilter:['open']}))
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape' && !document.querySelector('dialog[open]')&&!frame?.contentDocument?.querySelector('dialog[open]'))finish()}
    window.addEventListener('scroll',schedule,true);window.addEventListener('resize',schedule);window.addEventListener('keydown',escape)
    frame?.addEventListener('load',schedule);schedule()
    return ()=>{cancelAnimationFrame(raf);observer.disconnect();resize.disconnect();window.removeEventListener('scroll',schedule,true);window.removeEventListener('resize',schedule);window.removeEventListener('keydown',escape);frame?.removeEventListener('load',schedule)}
  },[ready,loaded,index,target])
  useEffect(()=>{
    if(loaded && !wasLoaded.current && index===0 && target==='file' && steps[1]?.steps[0]?.target==='source') setIndex(1)
    wasLoaded.current=loaded
  },[loaded,index,target,steps])
  function finish(){setIndex(null);try{localStorage.setItem(memoryKey,'seen')}catch{/* storage is optional */}}
  if(!ready || index===null || !pos) return null
  return createPortal(<div className="attendance-tour-layer statistics-tour">
    <div className="attendance-tour-focus" style={{left:pos.x,top:pos.y,width:pos.width,height:pos.height,boxShadow:'0 0 0 9999px rgb(30 45 66 / 36%)'}}/>
    <div ref={card} className="attendance-tour-card" role="region" aria-label="统计新手指引" style={{top:pos.top,left:pos.left,maxHeight:pos.maxHeight,width:'min(405px, calc(100vw - 24px))'}}>
      <div className="attendance-tour-top"><span>新手指引 · {index+1} / {steps.length}</span><button onClick={finish} aria-label="关闭新手指引">×</button></div>
      <h2>{!loaded && target!=='file'?'先选择文件':current.title}</h2><p>{!loaded && target!=='file'?'导入工作表后，即可继续当前步骤。':current.steps[0]?.text}</p>
      <div className="attendance-tour-actions"><button className="attendance-tour-skip" onClick={finish}>跳过指引</button><div><button className="secondary" disabled={!index} onClick={()=>setIndex(index-1)}>上一步</button><button onClick={()=>{
        if(index>=steps.length-1)finish()
        else if(!loaded && steps[index+1].steps[0]?.target!=='file') document.querySelector<HTMLButtonElement>('.project-import-zone button')?.click()
        else setIndex(index+1)
      }}>{index===steps.length-1?'完成':!loaded?'去选择文件':'下一步'}</button></div></div>
    </div>
    <div className="attendance-tour-arrow" style={{left:pos.arrow-6,top:pos.above?pos.top+(card.current?.offsetHeight??205)-6:pos.top-5,transform:pos.above?'rotate(225deg)':'rotate(45deg)',pointerEvents:'none'}}/>
  </div>,document.body)
}
