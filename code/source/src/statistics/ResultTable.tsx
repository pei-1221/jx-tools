import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import {menuTop} from '../cleaning/menu-placement'
import {type Config} from './config'
import {displayValue,type Column,type Report} from './report'
import type {Setting} from './Settings'
type Props={report:Report;config:Config;apply:(c:Config)=>void;settings:(s:Setting)=>void;drill:(index:number,col:Column)=>void}
/** 表头按钮控制当前列；独立的右边缘支持指针和键盘调宽。 */
export function ResultTable({report:r,config:c,apply,settings,drill}:Props){
 const table=useRef<HTMLTableElement>(null),trigger=useRef<HTMLButtonElement|null>(null),fly=useRef<HTMLDivElement>(null)
 const [menu,open]=useState<{col:Column;left:number;top:number}|null>(null),[widths,setWidths]=useState<Record<string,number>>({}),[page,setPage]=useState(0)
 const drag=useRef<{id:number;x:number;before:Record<string,number>;width:number}|null>(null)
 const columns=r.columns,dim=c.cross?c.rows.length:c.rows.length+Number(c.column>=0)
 const current=Math.min(page,Math.max(0,Math.ceil(r.lines.length/25)-1)),start=current*25
 useEffect(()=>{if(!menu)return
  fly.current?.querySelector('button')?.focus({preventScroll:true})
  const outside=(e:PointerEvent)=>{if(!fly.current?.contains(e.target as Node)&&!trigger.current?.contains(e.target as Node))open(null)}
  function escape(e:KeyboardEvent){if(e.key==='Escape'){open(null);trigger.current?.focus()}}
  const dismiss=()=>open(null)
  document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);window.addEventListener('resize',dismiss);document.addEventListener('scroll',dismiss,true)
  return ()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);window.removeEventListener('resize',dismiss);document.removeEventListener('scroll',dismiss,true)}
 },[menu])
 function actual(){return Object.fromEntries(Array.from(table.current!.querySelectorAll<HTMLElement>('[data-leaf]'),th=>[th.dataset.leaf!,th.getBoundingClientRect().width]))}
 function fit(col:Column,i:number,th:HTMLElement){
  const canvas=document.createElement('canvas').getContext('2d');if(!canvas)return
  const style=getComputedStyle(th);canvas.font=style.fontWeight+' '+style.fontSize+' '+style.fontFamily
  let px=canvas.measureText(col.label).width+62
  for(const row of r.grid.slice(1))px=Math.max(px,canvas.measureText(displayValue(row[i],col)).width+30)
  setWidths({...actual(),[col.id]:Math.max(56,Math.ceil(px))})
 }
 function header(col:Column,i:number){
  const sort=c.sort?.id===col.id?c.sort.direction:0
  return <th key={col.id} data-leaf={col.id} scope="col" rowSpan={c.cross&&col.field!==undefined?2:1} aria-sort={sort===1?'ascending':sort===-1?'descending':undefined}>
   <button className="jq-col" aria-label={col.title+'列操作'} aria-expanded={menu?.col.id===col.id} onClick={e=>{const b=e.currentTarget.getBoundingClientRect();trigger.current=e.currentTarget;open(menu?.col.id===col.id?null:{col,left:Math.max(4,Math.min(b.left,innerWidth-181)),top:menuTop(b.bottom+2,4,innerHeight)})}}><span className="jq-col-name">{col.label}{sort===1?' ↑':sort===-1?' ↓':''}</span><span aria-hidden="true">⌄</span></button>
   <span className="jq-width-grip" tabIndex={0} role="separator" aria-label={'调整'+col.title+'列宽'} aria-orientation="vertical" aria-valuemin={56} aria-valuenow={Math.round(widths[col.id]??150)} title="拖动调整列宽，双击适应内容"
    onPointerDown={e=>{if(!e.isPrimary||e.button!==0)return;open(null);const before=actual();drag.current={id:e.pointerId,x:e.clientX,before,width:before[col.id]};e.currentTarget.setPointerCapture(e.pointerId)}}
    onPointerMove={e=>{const d=drag.current;if(d?.id===e.pointerId)setWidths({...d.before,[col.id]:Math.max(56,d.width+e.clientX-d.x)})}}
    onPointerUp={()=>{drag.current=null}} onPointerCancel={()=>{if(drag.current)setWidths(drag.current.before);drag.current=null}}
    onDoubleClick={e=>fit(col,i,e.currentTarget.parentElement!)} onKeyDown={e=>{if(e.key==='Enter')fit(col,i,e.currentTarget.parentElement!);else if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();const before=actual();setWidths({...before,[col.id]:Math.max(56,before[col.id]+(e.key==='ArrowLeft'?-8:8))})}}}/>
  </th>
 }
 const fixed=columns.some(col=>widths[col.id])
 function cells(row:Report['grid'][number],i:number){return row.map((v,j)=><td key={columns[j].id} className={columns[j].metric?'stat-number':''}>{columns[j].metric?<button className="stat-value" onClick={()=>drill(i,columns[j])}>{displayValue(v,columns[j])}</button>:String(v??'')}</td>)}
 function act(fn:()=>void){open(null);trigger.current?.focus({preventScroll:true});fn()}
 return <><div className="stat-scroll"><table ref={table} aria-label="统计结果表" style={fixed?{width:columns.reduce((v,col)=>v+(widths[col.id]??150),0),minWidth:0}:{minWidth:columns.length*114}}>
 <colgroup>{columns.map(col=><col key={col.id} style={fixed?{width:widths[col.id]??150}:undefined}/>)}</colgroup>
 <thead>{c.cross?<><tr>{columns.slice(0,dim).map(header)}{r.blocks.map(b=><th key={JSON.stringify(b)} scope="colgroup" colSpan={c.metrics.length}>{b??'合计'}</th>)}</tr><tr>{columns.slice(dim).map((col,i)=>header(col,i+dim))}</tr></>:<tr>{columns.map(header)}</tr>}</thead>
 <tbody>{r.lines.slice(start,start+25).map((line,i)=><tr key={JSON.stringify(line.axis)}>{cells(line.values,start+i)}</tr>)}</tbody>
 <tfoot><tr>{cells(r.grid.at(-1)!,-1)}</tr></tfoot></table></div>
 <div className="stat-pager">{c.cross?'交叉统计':'分组汇总'} · {r.lines.length} 组{r.lines.length>25&&<span><button className="secondary" disabled={!current} onClick={()=>setPage(current-1)}>上一页</button> {current+1} / {Math.ceil(r.lines.length/25)} <button className="secondary" disabled={start+25>=r.lines.length} onClick={()=>setPage(current+1)}>下一页</button></span>}</div>
 {menu&&createPortal(<div className="stat-fly" ref={fly} style={{left:menu.left,top:menu.top}} onBlur={e=>{if(e.relatedTarget&&!e.currentTarget.contains(e.relatedTarget))open(null)}}>
 {menu.col.field!==undefined&&<button onClick={()=>act(()=>settings(menu.col.field===c.date?'period':menu.col.field!))}>{menu.col.field===c.date?'选择显示月份':'筛选'+menu.col.label}</button>}
 {([...(menu.col.metric?[-1,1]:[1,-1])] as (-1|1)[]).map(d=><button key={d} onClick={()=>act(()=>apply({...c,sort:{id:menu.col.id,direction:d}}))}>{d===1?menu.col.metric?'从小到大':'升序排列':menu.col.metric?'从大到小':'降序排列'}</button>)}
 {c.sort&&<button onClick={()=>act(()=>apply({...c,sort:null}))}>恢复默认顺序</button>}</div>,document.body)}</>
}
