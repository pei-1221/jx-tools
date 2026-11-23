import {useMemo,useState} from 'react'
import type {DataVersion} from '../domain/project'
import {WorkbenchPopover} from './WorkbenchPopover'
import {useDateDisplay} from './useDateDisplay'

/** 预览源行内容，大表按段浏览，也可直接输入 WPS 行号跳转。 */
export function HeaderRowPicker({source,index,disabled,onChange,bytes,fileName}:{
  source:DataVersion;index:number;disabled:boolean;onChange:(index:number)=>void;bytes?:Uint8Array;fileName:string
}) {
  const legacy=useDateDisplay(source.sheetStartRow===undefined?bytes:undefined,fileName,source.sheetName)
  const start=source.sheetStartRow??((legacy.display?.origin.r??0)+1)
  const [jump,setJump]=useState('')
  const offset=jump ? Number(jump)-start : Math.max(0,index-3)
  const first=source.rows.length<=30?0:offset
  const labels=useMemo(()=>{
    const dates=new Map<string,string>()
    for(const [r,c,,text] of source.dateCells??[]) {
      if (r>=first && r<first+30) dates.set(r+':'+c,text)
    }
    return source.rows.slice(first,first+30).map((row,i)=>row.map((value,c)=>
      dates.get((first+i)+':'+c)??String(value??'')).filter(value=>value.trim()).slice(0,4).map(value=>value.slice(0,45)).join(' · '))
  },[source,first])
  const valid=Number.isSafeInteger(offset) && offset>=0 && offset<source.rows.length
  return <div className="project-header-picker"><span>表头行</span>
    <WorkbenchPopover label={'表头行，第 '+(start+index)+' 行'} disabled={disabled||legacy.loading||!source.rows.length}
      trigger={<>第 {start+index} 行 <span aria-hidden="true">⌄</span></>}>
      {close=><>
        {source.rows.length>30 && <input type="number" min={start} max={start+source.rows.length-1} aria-label="跳至原表行号"
          placeholder="跳至行号" value={jump} onChange={e=>setJump(e.target.value)}/>}
        {(source.rows.length<=30 || valid) && labels.map((text,i)=>{
          const position=first+i
          return <button type="button" key={position} aria-pressed={index===position} disabled={!text && position!==0} onClick={()=>{
            close();setJump('');if (position!==index) onChange(position)
          }}><strong>第 {start+position} 行</strong><span>{text||'空白'}</span></button>
        })}
        {source.rows.length>30 && !valid && <small>请输入 {start} 至 {start+source.rows.length-1} 的行号</small>}
      </>}
    </WorkbenchPopover></div>
}
