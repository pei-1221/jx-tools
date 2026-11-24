import { useMemo, useState } from 'react'
import { WorkbenchPopover } from './WorkbenchPopover'
import { columnFilterValues, filterCounts } from './filter-values'
import type { Grid } from './table-query'

/** 仅展开一页候选项，搜索始终覆盖所有选项，已选值跨搜索保留。 */
export function FilterValuePicker({grid,column,values,change}:{
  grid:Grid; column:string; values:string[]; change:(values:string[])=>void
}) {
  const [search,setSearch] = useState('')
  const [limit,setLimit] = useState(80)
  const counts = useMemo(/* 统计每个可见筛选值及出现次数。 */ ()=>filterCounts(columnFilterValues(grid,grid.headers.indexOf(column))),[grid,column])
  const matches = useMemo(/* 按搜索条件筛选候选值。 */ ()=>counts.filter(/* 空值也可按其显示名搜索。 */ ([v])=>(v || '（空白）').includes(search)),[counts,search])
  const checked = new Set(values)
  return <div className="jq-field"><span>筛选值</span>
    <WorkbenchPopover className="jq-picker jq-filter-picker" label="选择筛选值"
      trigger={<><span>{values.length ? '已选 '+values.length+' 项' : '请选择'}</span><span aria-hidden="true">⌄</span></>}>
      {/* 显示值搜索框及候选复选项。 */ ()=><><input type="search" aria-label="搜索筛选值" placeholder="搜索筛选值" value={search}
        onChange={/* 更换搜索文字时重置展示数量。 */ e=>{setSearch(e.target.value);setLimit(80)}}/>
        <div className="jq-filter-options">{matches.slice(0,limit).map(/* 逐项显示数量与勾选状态。 */ ([value,count])=>
          <label key={value}><input type="checkbox" checked={checked.has(value)} onChange={/* 保存本次勾选或取消的值。 */ e=>
            change(e.target.checked ? [...values,value] : values.filter(/* 从选择中移除当前值。 */ v=>v!==value))}/>
            <span>{value || '（空白）'}</span><small>{count} 条</small></label>)}
          {!matches.length && <small>没有匹配的值</small>}
          {matches.length>limit && <button type="button" className="secondary" onClick={/* 继续显示后续八十个选项。 */ ()=>setLimit(limit+80)}>显示更多</button>}
        </div></>}
    </WorkbenchPopover></div>
}
