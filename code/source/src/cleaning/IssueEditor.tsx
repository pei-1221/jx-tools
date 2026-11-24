import { useLayoutEffect, useRef, useState } from 'react'
import { calendarKey } from './calendar-group'
import { offsetDate } from './date-offset'
import { converter } from './query-review'
import type { Issue } from './query-review'
import type { Query } from './table-query'

/** 把编辑框贴在选中的异常格旁，滚动和窗口变化后跟随单元格。 */
export function IssueEditor({issue,location,serial,q,date1904,resolve,close}:{
  issue:Issue; location:string; serial:string; q:Query; date1904:boolean
  resolve:(value?:string)=>void; close:()=>void
}){
  const [value,setValue]=useState(q.action==='manual'?String(issue.original??''):'')
  const panel=useRef<HTMLDivElement>(null)
  const field=useRef<HTMLInputElement>(null)
  useLayoutEffect(/* 将修正面板定位到当前异常单元格旁。 */ ()=>{
    const el=document.getElementById('jq-issue-'+issue.row)
    if(!el||!panel.current)return
    el.scrollIntoView({block:'nearest',inline:'nearest'})
    /** 根据空间调整浮层坐标避免溢出屏幕。 */
    function place(){
      if(!el||!panel.current)return
      const r=el.getBoundingClientRect(), width=panel.current.offsetWidth, height=panel.current.offsetHeight
      const x=r.right+width+8<innerWidth?r.right+6:Math.max(6,r.left-width-6)
      panel.current.style.left=x+'px'
      panel.current.style.top=Math.max(6,Math.min(r.top,innerHeight-height-6))+'px'
    }
    place()
    field.current?.focus({preventScroll:true})
    window.addEventListener('scroll',place,true)
    window.addEventListener('resize',place)
    return /* 卸载时移除滚动和尺寸监听。 */ ()=>{window.removeEventListener('scroll',place,true);window.removeEventListener('resize',place)}
  },[issue.row])
  let message=''
  if(value.trim()){
    try{
      if(q.action==='dateOffset') offsetDate(value,Number(q.value)*(q.mode==='subtract'?-1:1),date1904)
      else if(q.calendarGroup) calendarKey(value,q.calendarGroup.unit,date1904)
      else converter(q,date1904)(value,true)
    }catch(e){message=e instanceof Error?e.message:'格式无效'}
  }
  const valid=q.action==='manual'?value!==String(issue.original??''):!!value.trim()&&!message
  return <div className="jq-issue-editor" role="dialog" aria-label="核对异常值" ref={panel}
    onKeyDown={/* 用退出键关闭或回车确认有效修正。 */ e=>{if(e.key==='Escape')close();if(e.key==='Enter'&&e.target===field.current&&valid)resolve(value)}}>
    <div><strong>{location}{serial && ' · 序号 '+serial}</strong><button type="button" aria-label="关闭修正框" onClick={close}>×</button></div>
    <p>{message||issue.reason}</p><input ref={field} aria-label="修正值" value={value} maxLength={32767}
      placeholder={q.action==='date'?'输入核实后的日期':'输入核实后的值'} onChange={/* 暂存尚未提交的单元格输入。 */ e=>setValue(e.target.value)}/>
    <footer><button className="secondary" onClick={/* 确认保留当前单元格原值。 */ ()=>resolve()}>保留原值</button><button disabled={!valid} onClick={/* 提交已核实的修正内容。 */ ()=>resolve(value)}>确认修正</button></footer>
  </div>
}
