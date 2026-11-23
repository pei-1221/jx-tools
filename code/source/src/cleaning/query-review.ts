import { utils } from 'xlsx'
import type { Cell } from '../domain/spreadsheet.ts'
import { limits } from '../domain/resource-limits.ts'
import type { Query, Grid } from './table-query.ts'
import { convertCell } from './conversions.ts'
import type { CleaningOperation, CleaningStep } from './types.ts'

export type Decision = { id: number; original: Cell; value?: string }
export type Issue = { row: number; column: number; id: number; original: Cell; reason: string }
export type Duplicate = { key: string; rows: number[] }
export type Review = { matched?: number; issues: Issue[]; duplicates: Duplicate[] }

/** 来源行在排序、分页后保持稳定；汇总或追加形成的结果行单独编号。 */
export function rowKey(grid: Grid, row: number) {
  return grid.sourceRows[row-1] || -row
}

/** 重放前验证依赖原值的人工决定，避免新版金额导致历史修正被跳过。 */
export function checkDecisions(grid:Grid, step:Query) {
  if (step.decisions?.length) {
    const originals = new Map<number,unknown>()
    const column = grid.headers.indexOf(step.calendarGroup?.column ?? step.columns[0])
    for (let i=1;i<grid.rows.length;i++) originals.set(rowKey(grid,i),grid.rows[i][column] ?? null)
    if (step.decisions.some(d=>!originals.has(d.id) || originals.get(d.id)!==d.original))
      throw new Error('人工修正所依据的原值已变化')
  }
  if (step.keepRows?.length) {
    const cols=step.columns.map(name=>grid.headers.indexOf(name))
    const keys=new Map<number,string>()
    for (let i=1;i<grid.rows.length;i++) keys.set(rowKey(grid,i),JSON.stringify(cols.map(c=>grid.rows[i][c]??null)))
    if (step.keepRows.some(k=>keys.get(k.id)!==k.key)) throw new Error('去重步骤的保留记录已变化')
  }
}

/** 只在可追溯到工作簿时显示原表坐标。 */
export function address(grid: Grid, row: number, col: number, origin?: {r:number;c:number}, sourceWidth = Infinity) {
  const source = grid.sourceRows[row-1]
  const original = grid.sourceColumns?.[col] ?? col
  return source && origin && original >= 0 && original < sourceWidth ? utils.encode_cell({r:source-1+origin.r,c:original+origin.c}) : '结果 '+utils.encode_cell({r:row,c:col})
}

/** 对原值或用户输入使用同一个校验器；仅检查的字段保持原始格式。 */
export function converter(q: Query, date1904: boolean) {
  const operation = q.action === 'type' ? q.mode === 'date' ? 'date' : 'number' : q.action as CleaningOperation
  const formats={formatPhone:'phone',formatCertificate:'certificate',formatEmail:'email'} as const
  const rule: CleaningStep = {id:'column', operation:Object.hasOwn(formats,q.action)?formats[q.action as keyof typeof formats]:operation, columns:[], value:q.action==='amount'?'auto':q.value,
    replacement:q.extra, digits:q.action==='round'?Number(q.mode):undefined, dateTime:'preserve',
    phoneRegion:q.mode==='generic'?'generic':'cn',phoneOutput:q.mode==='international'?'international':'local',
    certificateMode:q.mode==='generic'?'generic':'cn',format:q.action==='date'||q.action==='time'?q.mode:'YYYY-MM-DD'}
  const checkOnly = ['required','phone','certificate','email'].includes(q.action)
  return (cell:Cell, correcting=false):Cell => {
    if (q.action==='type' && q.mode==='text') return cell===null?null:String(cell)
    const value = correcting && q.action==='round' ? convertCell(cell,{...rule,operation:'number'},date1904) : cell
    const result=convertCell(value,rule,date1904)
    return checkOnly?cell:result
  }
}

/** 逐格生成结果，人工修正同时匹配来源行与原值，避免套用到其他数据。 */
export function convertColumn(grid:Grid, q:Query, column:number, date1904:boolean, review?:Review):Grid {
  const convert = converter(q,date1904)
  const decisions = new Map(q.decisions?.map(d=>[d.id,d]))
  const rows=grid.rows.map((row,index)=>{
    if (!index) return row
    const original=row[column]??null, id=rowKey(grid,index), decision=decisions.get(id)
    const applies=decision && original===decision.original
    let value:Cell
    try {
      if (applies && decision.value === undefined) return row
      value = applies && decision.value !== undefined ? convert(decision.value, true) : convert(original)
    } catch(e) {
      const reason=e instanceof Error?e.message:'格式无效'
      if (!q.review || (applies && decision.value!==undefined)) throw new Error('第 '+(id>0?id:index+1)+' 行：'+reason,{cause:e})
      if (!applies) review?.issues.push({row:index,column,id,original,reason:reason.replace(/，原值保留$/,'')})
      return row
    }
    if (value===original) return row
    const output=row.slice()
    output[column]=value
    return output
  })
  return {...grid,rows}
}

/** 逐组匹配保留选择，没有指定时沿用最早一条。 */
export function deduplicate(grid:Grid,columns:number[],q:Query,review?:Review):Grid {
  const groups=new Map<string,number[]>()
  grid.rows.slice(1).forEach((row,i)=>{
    const key=JSON.stringify(columns.map(c=>row[c]??null))
    const group=groups.get(key)
    if (group) group.push(i+1)
    else groups.set(key,[i+1])
  })
  const keep=new Set<number>()
  const choices=new Map(q.keepRows?.map(x=>[x.key,x.id]))
  for(const [key,rows] of groups){
    if(rows.length>1) review?.duplicates.push({key,rows})
    const preferred=choices.get(key)
    keep.add(preferred===undefined?rows[0]:rows.find(r=>rowKey(grid,r)===preferred)??rows[0])
  }
  return {...grid,rows:grid.rows.filter((_,i)=>!i||keep.has(i)),sourceRows:grid.sourceRows.filter((_,i)=>keep.has(i+1))}
}

/** 验证恢复项目中的人工决定，拒绝无效值及超出表格范围的记录。 */
export function validReview(q:Query) {
  const validId=(n:number)=>Number.isSafeInteger(n)&&n!==0&&Math.abs(n)<=limits.dataRows+1
  return (q.review===undefined||typeof q.review==='boolean') &&
    (q.decisions===undefined||(Array.isArray(q.decisions)&&q.decisions.length<=limits.dataRows&&q.decisions.every(d=>
      d&&validId(d.id)&&(d.original===null||['string','number','boolean'].includes(typeof d.original))&&
      (d.value===undefined||typeof d.value==='string'&&d.value.length<=limits.textLength)))) &&
    (q.keepRows===undefined||(Array.isArray(q.keepRows)&&q.keepRows.length<=limits.dataRows&&q.keepRows.every(d=>d&&validId(d.id)&&typeof d.key==='string')))
}
