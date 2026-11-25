import { utils } from 'xlsx'
import type { Cell } from '../domain/spreadsheet.ts'
import { limits } from '../domain/resource-limits.ts'
import type { Query, Grid } from './table-query.ts'
import { convertCell } from './conversions.ts'
import type { CleaningOperation, CleaningStep } from './types.ts'

export type Decision = { id: number; groupKey?: string; original: Cell; value?: string }
export type Issue = { row: number; column: number; id: number; original: Cell; reason: string }
export type Duplicate = { key: string; rows: number[] }
export type Review = { matched?: number; issues: Issue[]; duplicates: Duplicate[] }

/** 来源行在排序、分页后保持稳定；汇总或追加形成的结果行单独编号。 */
export function rowKey(grid: Grid, row: number) {
  return grid.sourceRows[row-1] || -row
}

/** 查找已记录的分组字段和值。组消失或不唯一时请用户重新核对。 */
export function resolveReviewRows(grid: Grid, step: Query): Query {
  if (!step.decisions?.some(/* 检查人工修正是否绑定了分组。 */ d=>d.groupKey !== undefined) && !step.keepRows?.some(/* 检查保留记录是否绑定了分组。 */ d=>d.groupKey !== undefined)) return step
  const rows = new Map<string,number>()
  grid.groupKeys?.forEach(/* 建立分组与行位置的映射并标识冲突。 */ (key,i) => {
    if (key !== null) rows.set(key, rows.has(key) ? 0 : i+1)
  })
  /** 仅当原分组仍唯一时重定位该决定。 */
  function locate<T extends {id:number;groupKey?:string}>(item:T):T {
    if (item.groupKey === undefined) return item
    const row = rows.get(item.groupKey)
    if (!row) throw new Error('原分组已变化，请重新核对该步骤的保留记录或人工修正。')
    return {...item,id:rowKey(grid,row)}
  }
  const resolved = {...step, decisions:step.decisions?.map(locate), keepRows:step.keepRows?.map(locate)}
  checkDecisions(grid,resolved)
  return resolved
}

/** 无法仅凭旧版位置区分两个原值相同的派生行。 */
export function hasPositionalReview(step:Query) {
  return [...(step.decisions ?? []), ...(step.keepRows ?? [])].some(
    /* 只有缺少分组标识的派生行才需要重新核对。 */ item=>item.id<0 && !item.groupKey)
}

/** 修改前置步骤前检查保存格式，防止旧决定被套用到不同的行。 */
export function checkFollowingReviews(steps:Query[]) {
  if (steps.some(hasPositionalReview))
    throw new Error('后续步骤含按位置保存的人工决定，请先移除该决定所在的步骤，调整后重新核对。')
}

/** 重放前验证依赖原值的人工决定，避免新版金额导致历史修正被跳过。 */
export function checkDecisions(grid:Grid, step:Query) {
  if (step.decisions?.length) {
    const originals = new Map<number,unknown>()
    const column = grid.headers.indexOf(step.calendarGroup?.column ?? step.columns[0])
    for (let i=1;i<grid.rows.length;i++) originals.set(rowKey(grid,i),grid.rows[i][column] ?? null)
    if (step.decisions.some(/* 校验目标记录存在且原值仍一致。 */ d=>!originals.has(d.id) || originals.get(d.id)!==d.original))
      throw new Error('人工修正所依据的原值已变化')
  }
  if (step.keepRows?.length) {
    const cols=step.columns.map(/* 定位去重字段的当前列。 */ name=>grid.headers.indexOf(name))
    const keys=new Map<number,string>()
    for (let i=1;i<grid.rows.length;i++) keys.set(rowKey(grid,i),JSON.stringify(cols.map(/* 生成当前记录的复合去重键。 */ c=>grid.rows[i][c]??null)))
    if (step.keepRows.some(/* 验证保留记录仍属于原重复组。 */ k=>keys.get(k.id)!==k.key)) throw new Error('去重步骤的保留记录已变化')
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
  return /* 按当前规则返回原值或转换值。 */ (cell:Cell, correcting=false):Cell => {
    if (q.action==='type' && q.mode==='text') return cell===null?null:String(cell)
    const value = correcting && q.action==='round' ? convertCell(cell,{...rule,operation:'number'},date1904) : cell
    const result=convertCell(value,rule,date1904)
    return checkOnly?cell:result
  }
}

/** 逐格生成结果，人工修正同时匹配来源行与原值，避免套用到其他数据。 */
export function convertColumn(grid:Grid, q:Query, column:number, date1904:boolean, review?:Review):Grid {
  const convert = converter(q,date1904)
  const decisions = new Map(q.decisions?.map(/* 按目标记录索引核对决定。 */ d=>[d.id,d]))
  const rows=grid.rows.map(/* 逐行检查并应用与原值相符的决定。 */ (row,index)=>{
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
  grid.rows.slice(1).forEach(/* 汇集具有相同去重键的记录。 */ (row,i)=>{
    const key=JSON.stringify(columns.map(/* 读取当前去重组合的各字段。 */ c=>row[c]??null))
    const group=groups.get(key)
    if (group) group.push(i+1)
    else groups.set(key,[i+1])
  })
  const keep=new Set<number>()
  const choices=new Map(q.keepRows?.map(/* 按组记录用户选择保留的记录。 */ x=>[x.key,x.id]))
  for(const [key,rows] of groups){
    if(rows.length>1) review?.duplicates.push({key,rows})
    const preferred=choices.get(key)
    keep.add(preferred===undefined?rows[0]:rows.find(/* 按稳定记录标识查找指定项。 */ r=>rowKey(grid,r)===preferred)??rows[0])
  }
  return {...grid,rows:grid.rows.filter(/* 保留表头与选定记录。 */ (_,i)=>!i||keep.has(i)),sourceRows:grid.sourceRows.filter(/* 让来源行号与去重结果同步。 */ (_,i)=>keep.has(i+1)), groupKeys:grid.groupKeys?.filter(/* 让分组标识与去重结果同步。 */ (_,i)=>keep.has(i+1))}
}

/** 验证恢复项目中的人工决定，拒绝无效值及超出表格范围的记录。 */
export function validReview(q:Query) {
  const validId=/* 限制核对行号为有效的非零整数。 */ (n:number)=>Number.isSafeInteger(n)&&n!==0&&Math.abs(n)<=limits.dataRows+1
  return (q.review===undefined||typeof q.review==='boolean') &&
    (q.decisions===undefined||(Array.isArray(q.decisions)&&q.decisions.length<=limits.dataRows&&q.decisions.every(/* 校验序列化修正的标识、原值与输入。 */ d=>
      d&&validId(d.id)&&(d.groupKey===undefined||typeof d.groupKey==='string')&&(d.original===null||['string','number','boolean'].includes(typeof d.original))&&
      (d.value===undefined||typeof d.value==='string'&&d.value.length<=limits.textLength)))) &&
    (q.keepRows===undefined||(Array.isArray(q.keepRows)&&q.keepRows.length<=limits.dataRows&&q.keepRows.every(/* 校验去重决定的记录标识和分组键。 */ d=>d&&validId(d.id)&&(d.groupKey===undefined||typeof d.groupKey==='string')&&typeof d.key==='string')))
}
