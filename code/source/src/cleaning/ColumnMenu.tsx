import { useState } from 'react'
import type { KeyboardEvent } from 'react'
import { queryLabels } from './table-query'
import type { Action } from './table-query'
import { menuTop, placeChild } from './menu-placement'
import type { Panel, Side } from './menu-placement'

type Entry = 'toggleTotal' | Action | {label:string; items:Entry[]}
const entries = /* 生成表头菜单的操作及分组。 */ (rename:boolean):Entry[] => ['filter','sort','replace','distinct','split','dateOffset',
  {label:'填充空值',items:['fillDown','fillUp','fillValue']},
  {label:'文本整理',items:[
    {label:'空格处理',items:['trim','collapseSpaces','removeSpaces']},
    'invisible',{label:'大小写转换',items:['upper','lower']},{label:'全角与半角',items:['halfWidth','fullWidth']},
    {label:'联系方式与证件',items:['formatPhone','formatCertificate','formatEmail']}]},
  {label:'数字整理',items:['amount','number','percent','round']},
  {label:'格式与类型',items:rename ? ['date','time','type'] : ['date','time','type','rename']},
  'required','manual']

/** 在表头旁展开分组，用同一计算结果定位面板和绘制该分组唯一的箭头。 */
export function ColumnMenu({column,anchor,rename,choose,close,totalShown,toggleTotal}:{
  totalShown:boolean; toggleTotal:()=>void
  column:string;anchor:{right:number;bottom:number};rename:boolean;choose:(action:Action)=>void;close:()=>void
}) {
  const [path,setPath]=useState<string[]>([])
  const viewport={width:window.innerWidth,height:window.innerHeight}
  const root:Entry[]=rename?['rename',...entries(true)]:entries(false)
  root.push('toggleTotal')
  const width=Math.min(176,viewport.width-8)
  const left=Math.max(4,Math.min(anchor.right-width,viewport.width-width-4))
  const rootPanel={left,top:menuTop(anchor.bottom,root.length,viewport.height),width}
  /** 根据层级和可用空间放置子菜单。 */
  function renderPanel(items:Entry[],panel:Panel,level:number,preferred:Side,label:string) {
    /** 按当前层级展开或收起分组。 */
    function show(group?:string) {
      setPath(/* 替换当前层及其下级路径。 */ previous=>{
        const next=previous.slice(0,level)
        if(group)next.push(group)
        return next.join('/')===previous.join('/')?previous:next
      })
    }
    /** 用方向键在当前菜单项之间移动。 */
    function navigate(event:KeyboardEvent<HTMLButtonElement>) {
      if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return
      const buttons=Array.from(event.currentTarget.closest('[data-panel]')!.querySelectorAll<HTMLButtonElement>(':scope > div > button'))
      const i=buttons.indexOf(event.currentTarget)
      const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(i+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length
      event.preventDefault();buttons[next]?.focus()
    }
    return <div className="jq-flyout" data-panel={level} aria-label={label} style={{left:panel.left,top:panel.top,width:panel.width}}>
      {items.map(/* 区分可执行操作和子菜单入口。 */ (entry,index)=>{
        const group=typeof entry==='object'?entry:undefined
        const title=typeof entry==='string'?(entry==='toggleTotal'?(totalShown?'隐藏合计':'显示合计'):entry==='type'?'转为文本':queryLabels[entry]):entry.label
        const child=placeChild(panel,panel.top+5+index*34,group?.items.length??0,viewport,preferred)
        const expanded=!!group && path[level]===title
        return <div key={title}><button type="button" className="secondary" aria-expanded={group?expanded:undefined}
          onPointerEnter={/* 鼠标进入分组时展开子菜单。 */ e=>{if(e.pointerType==='mouse')show(group?.label)}}
          onClick={/* 执行所选工具或打开下一级。 */ ()=>{if(entry==='toggleTotal')toggleTotal();else if(typeof entry==='string')choose(entry);else show(title)}}
          onKeyDown={/* 用键盘打开子菜单并聚焦首项。 */ e=>{
            navigate(e)
            if(group && e.key===(child.side==='left'?'ArrowLeft':'ArrowRight')){
              e.preventDefault();show(title)
              const owner=e.currentTarget.parentElement
              requestAnimationFrame(/* 将焦点移入展开的菜单。 */ ()=>owner?.querySelector<HTMLButtonElement>('[data-panel] button')?.focus())
            }
          }}>
          {group && child.side==='left' && <span aria-hidden="true">‹</span>}
          <span className="jq-menu-label">{title}</span>
          {group && child.side==='right' && <span aria-hidden="true">›</span>}
        </button>{group && expanded && renderPanel(group.items,child,level+1,child.side,title)}</div>
      })}
    </div>
  }
  const preferred:Side=viewport.width-rootPanel.left-width>=344 || rootPanel.left<344?'right':'left'
  return <><div className="jq-dismiss" onClick={close}/>{renderPanel(root,rootPanel,0,preferred,column+' 列操作')}</>
}
