import type { Cell, ExportDates } from '../domain/spreadsheet.ts'
import { checkTableShape, limits } from '../domain/resource-limits.ts'
import { normalizeCleaningDate } from './date-conversion.ts'
import { rowKey, type Review } from './query-review.ts'
import type { Grid, Query } from './table-query.ts'

const dayMs = 86400000
const format = 'yyyy-mm-dd hh:mm:ss'

/** 按自然日计算，不经过本地时区。转换为 Excel 序号时跳过 1900 年虚构的闰日。 */
export function offsetDate(cell:Cell, days:number, date1904:boolean) {
  const text = normalizeCleaningDate(cell,{id:'date-offset',operation:'date',columns:[],dateTime:'preserve'},date1904)
  if (typeof text !== 'string' || !text) throw new Error('请输入有效日期')
  if (/\.\d*[1-9]/.test(text)) throw new Error('日期含小数秒，请核实到秒后再计算')
  const iso = text.replace(/\.0+$/,'').replace(' ','T')
  const ms = Date.parse((iso.length===10 ? iso+'T00:00:00' : iso)+'Z') + days*dayMs
  const epoch = date1904 ? Date.UTC(1904,0,1) : Date.UTC(1899,11,31)
  if (!Number.isFinite(ms) || ms < (date1904 ? epoch : Date.UTC(1900,0,1)) || ms >= Date.UTC(10000,0,1))
    throw new Error('结果超出当前工作簿的日期范围')
  const serial = (ms-epoch)/dayMs + Number(!date1904 && ms>=Date.UTC(1900,2,1))
  return {serial,text:new Date(ms).toISOString().slice(0,19).replace('T',' ')}
}

/** 在源列右侧插入真正的日期单元格。更正值仅用于本次计算，保留源列及其格式。 */
export function addDateOffset(grid:Grid,q:Query,column:number,date1904:boolean,review?:Review):Grid {
  if (!/^\d+$/.test(q.value) || !Number.isSafeInteger(Number(q.value)) || !['add','subtract'].includes(q.mode))
    throw new Error('天数须为非负整数，请选择加或减。')
  const days = Number(q.value) * (q.mode==='subtract' ? -1 : 1)
  const title = q.target.trim()
  if (!title || title.length>limits.textLength || grid.headers.some(/* 检查日期结果列名是否重复。 */ h=>h.trim()===title))
    throw new Error('请填写未使用的结果列名。')
  checkTableShape(grid.rows.length,grid.headers.length+1,'日期加减结果')
  const dest = column+1
  const dateCells:ExportDates['cells'] = (grid.dateCells??[]).map(/* 将插入位置之后的日期格式右移。 */ ([r,c,f,t])=>[r,c>=dest?c+1:c,f,t])
  const decisions = new Map(q.decisions?.map(/* 按记录索引日期核对决定。 */ d=>[d.id,d]))
  const rows = grid.rows.map(/* 逐行写入新日期并记录异常。 */ (row,r)=>{
    let result:Cell = r===0 ? title : null
    const original = row[column] ?? null
    if (r && original!==null && String(original).trim()) {
      const id = rowKey(grid,r)
      const decision = decisions.get(id)
      const applies = decision && decision.original===original
      if (!applies || decision.value!==undefined) {
        try {
          const date = offsetDate(applies ? decision.value! : original,days,date1904)
          result = date.serial
          dateCells.push([r,dest,format,date.text])
        } catch (error) {
          const reason = error instanceof Error ? error.message : '无法计算日期'
          if (!q.review || applies) throw new Error('第 '+(id>0?id:r+1)+' 行：'+reason,{cause:error})
          review?.issues.push({row:r,column,id,original,reason})
        }
      }
    }
    const left = Array.from({length:dest},/* 补齐新增字段左侧的原始列。 */ (_,i)=>row[i]??null)
    return [...left,result,...row.slice(dest)]
  })
  const sourceColumns = [...(grid.sourceColumns ?? grid.headers.map(/* 建立未调整列序时的来源映射。 */ (_,i)=>i))]
  sourceColumns.splice(dest,0,-1)
  const headers = [...grid.headers]
  headers.splice(dest,0,title)
  return {...grid,rows,headers,sourceColumns,dateCells}
}
