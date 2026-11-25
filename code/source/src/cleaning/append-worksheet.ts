import type { DataVersion, Project } from '../domain/project.ts'
import type { ExportDates } from '../domain/spreadsheet.ts'
import {checkTableShape} from '../domain/resource-limits.ts'
import type {Grid,Query} from './table-query.ts'

/** 仅在应用成功的事务中登记所选工作簿，不切换主表或其他模块。 */
export function attachMergeFile(project:Project, file:Project | undefined, plan:Query[]):Project {
  if (!file || !plan.some(/* 判断本次步骤是否引用暂存工作簿。 */ q=>q.action==='tables' && file.versions.some(/* 按版本编号核实所选外部工作表。 */ v=>v.id===q.sheet))) return project
  return {...project,sources:[...(project.sources??[]),...(file.sources??[])],versions:[...project.versions,...file.versions]}
}

/** 两表日历日期换用主表纪年基准，纯时间及累计时长沿用原数值。 */
export function convertDateSystem(value:number, format:string, from1904:boolean, to1904:boolean):number {
  if (from1904 === to1904) return value
  const calendar=format.replace(/"[^"]*"|\\.|\[[^\]]*\]/g,'')
  if (/[yd]/i.test(calendar) || (/m/i.test(calendar) && !/[hs]/i.test(calendar))) {
    if (!from1904 && value < 61) throw new Error('两份工作簿的日期系统不同，无法安全换算 1900 年初的日期。')
    return value + (from1904 ? 1462 : -1462)
  }
  return value
}

/** 同名字段可跨列位追加，补充文件的列必须能唯一对应。 */
export function appendWorksheet(grid:Grid,other:Grid,source:DataVersion,date1904:boolean):Grid {
  if (source.mergeOwnerId) {
    for (const [label,table] of [['当前表',grid],[source.label,other]] as const) {
      const names=(table.rows[0]??[]).map(/* 清理表头空格后检查空名及重名。 */ cell=>String(cell??'').trim())
      if (!names.length || names.includes('')) throw new Error(label+' 的表头为空，请先补全列名。')
      const seen=new Set<string>()
      for (const name of names) {
        if (seen.has(name)) throw new Error(label+' 有重名列「'+name+'」，请先区分列名。')
        seen.add(name)
      }
    }
  }
  const missing=grid.headers.filter(/* 列出另一张表缺少的字段。 */ h=>!other.headers.includes(h))
  const extra=other.headers.filter(/* 列出另一张表额外包含的字段。 */ h=>!grid.headers.includes(h))
  if(missing.length || extra.length) {
    const details=[missing.length && '缺少「'+missing.join('、')+'」',extra.length && '多出「'+extra.join('、')+'」'].filter(Boolean)
    throw new Error(source.label+' '+details.join('，')+'。请核对所选工作表。')
  }
  const order=grid.headers.map(/* 将主表字段映射到追加表列序。 */ h=>other.headers.indexOf(h))
  checkTableShape(grid.rows.length+other.rows.length-1,order.length,'追加结果')
  const added=other.rows.slice(1).map(/* 按主表顺序读取追加行。 */ row=>order.map(/* 缺失单元格以空值补齐。 */ c=>row[c]??null))
  const dates=[...(grid.dateCells??[])]
  for (const [row,col,format,text] of other.dateCells??[]) {
    const outputCol=order.indexOf(col)
    const value=added[row-1]?.[outputCol]
    if (typeof value!=='number') continue
    added[row-1][outputCol]=convertDateSystem(value,format,source.date1904,date1904)
    dates.push([grid.rows.length+row-1,outputCol,format,text])
  }
  return {...grid,rows:[...grid.rows,...added], ...(grid.groupKeys && {groupKeys:[...grid.groupKeys,...added.map(/* 追加行不继承主表的分组标识。 */ ()=>null)]}),sourceRows:[...grid.sourceRows,...added.map(/* 追加行不占用主表的来源行号。 */ ()=>0)],...(dates.length && {dateCells:dates})}
}

/** 排序、筛选和拆分后仅传递仍属于同一个数值单元格的原始日期格式。 */
export function carryDateCells(before:Grid,after:Grid,q:Query):ExportDates['cells'] {
  const byRow=['sort','filter','distinct','unique','removeEmptyRows'].includes(q.action)
    ? new Map(after.rows.map(/* 按记录引用定位变动后的日期行。 */ (row,i)=>[row,i])) : undefined
  const offset=after.headers.length-before.headers.length
  const split=q.action==='split'?before.headers.indexOf(q.columns[0]):-1
  const result:ExportDates['cells']=[]
  for (const [r,c,pattern,text] of before.dateCells??[]) {
    const row=byRow?byRow.get(before.rows[r]):r
    if(row===undefined || (split===c && q.keepOriginal===false))continue
    const column=split>=0 && c>split?c+offset:c
    if(typeof before.rows[r]?.[c]==='number' && before.rows[r][c]===after.rows[row]?.[column])
      result.push([row,column,pattern,text])
  }
  return result
}
