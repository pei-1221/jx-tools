import type { Cell } from '../domain/spreadsheet.ts'
import type { Grid, Query } from './table-query.ts'
import type { Review } from './query-review.ts'

export type Feedback = {
  message: string
  passed?: boolean
  first?: number
  column?: number
  header?: number
  appendedFrom?: number
  marked?: boolean
}

const checks = new Set(['required','phone','certificate','email'])

/** 汇总本步骤在整张表上的实际效果，行位置变化与值变化分别处理。 */
export function previewFeedback(before: Grid, after: Grid, q: Query, review: Review): Feedback {
  const count = before.rows.length - 1
  const remaining = after.rows.length - 1
  const removed = count - remaining
  const column = before.headers.indexOf(q.columns[0])
  const newColumn = after.headers.length - 1
  switch (q.action) {
    case 'keepColumns': return {message:'保留 '+after.headers.length+' 列，移除 '+(before.headers.length-after.headers.length)+' 列'}
    case 'orderColumns': {
      const moved = after.headers.filter(/* 识别顺序发生变动的列名。 */ (name,i) => name !== before.headers[i]).length
      return moved ? {message:moved+' 列的位置将调整'} : {message:'列顺序未变',passed:true}
    }
    case 'split': return {message:'预览将新增 '+(after.headers.length-before.headers.length+Number(q.keepOriginal===false))+' 列'}
    case 'dateOffset': return {message:'新增 1 列',header:column+1}
    case 'filter': return {message: '保留 ' + remaining + ' 行，共 ' + count + ' 行'}
    case 'sort': {
      const moved = after.rows.reduce(/* 统计记录位置发生变化的行数。 */ (sum,row,i)=>sum + Number(row !== before.rows[i]),0)
      return moved ? {message: moved+' 行顺序将调整'} : {message:'原顺序已符合要求',passed:true}
    }
    case 'distinct': case 'unique':
      return removed ? {message:'发现 '+review.duplicates.length+' 组重复，将移除 '+removed+' 行'} : {message:'没有重复记录',passed:true}
    case 'removeTailRows': return {message:'将删除末尾 '+removed+' 行，保留 '+remaining+' 行'}
    case 'removeEmptyRows':
      return removed ? {message:'将删除 '+removed+' 个完全空白行'} : {message:'没有完全空白行',passed:true}
    case 'group': {
      const exactText = q.mode === 'sum' && after.rows.some(/* 仅在汇总值超过工作表数值精度时说明导出类型。 */ (row,i)=>i>0 && typeof row[newColumn]==='string')
      return {message:count+' 行汇总为 '+remaining+' 组'+(exactText?'，超出数值精度的合计将按文本保存':''),header:newColumn}
    }
    case 'rename':
      return before.rows[0][column] === after.rows[0][column] ? {message:'列名未变',passed:true}
        : {message:'列名由「'+(before.rows[0][column] || '空白')+'」改为「'+q.target.trim()+'」',header:column}
    case 'markDuplicates': {
      const marked=after.rows.slice(1).filter(/* 仅统计重复标记列中命中的记录。 */ row=>row[newColumn]==='重复').length
      return {message:'将新增「'+after.headers[newColumn]+'」列，'+marked+' 条记录重复',header:newColumn,marked:true}
    }
    case 'formula': case 'combine': return {message:'将新增「'+after.headers[newColumn]+'」列',header:newColumn}
    case 'tables':
      if(q.mode==='append') return {message:'将追加 '+(remaining-count)+' 行，合计 '+remaining+' 行',appendedFrom:count+1}
      return {message:'匹配 '+review.matched+' 行，'+(count-(review.matched??0))+' 行未匹配',header:newColumn}
    case 'saved': return {message:'历史规则预览 · '+remaining+' 行，'+after.headers.length+' 列'}
  }
  let changed=0, first: number|undefined
  for(let row=1;row<after.rows.length;row++){
    if((before.rows[row][column]??null) !== (after.rows[row][column]??null)){
      changed++
      first ??= row
    }
  }
  const kept=q.decisions?.filter(/* 统计明确保留原值的决定。 */ d=>d.value===undefined).length??0
  const keptText=kept?'，已确认保留 '+kept+' 处原值':''
  if(changed) return {message:'预览将修改 '+changed+' 个单元格'+keptText,column,first}
  if(review.issues.length || kept) return {message:'已检查 '+count+' 行'+keptText}
  if(!count) return {message:'当前没有数据行'}
  if(checks.has(q.action)) return {message:'已检查 '+count+' 行，'+q.columns[0]+(q.action==='required'?'列没有空值':'列未发现格式异常'),passed:true}
  return {message:'无需修改',passed:true}
}

/** 将看似相同的文本、数字和隐藏字符差异转成可读的提示。 */
export function changeDescription(original:Cell, next:Cell, action:Query['action'], shownOriginal?:string, shownNext?:string){
  const label=/* 区分空白、数字、布尔值和文本。 */ (v:Cell)=>v===null?'空白':typeof v==='number'?'数字':typeof v==='boolean'?'布尔值':'文本'
  const visible=/* 在变更对照中标出难以辨认的空白字符。 */ (v:Cell,shown?:string)=>String(shown??v??'').replace(/ /g,'␣').replace(/\u3000/g,'〔全角空格〕').replace(/\u00a0/g,'〔不换行空格〕').replace(/\t/g,'〔制表符〕').replace(/\n/g,'〔换行〕')||'空白'
  if(action==='invisible' && typeof original==='string' && typeof next==='string'){
    const removed=Array.from(original).filter(/* 查找仅在原值中出现的字符。 */ c=>!next.includes(c))
    const zero=removed.every(/* 判断删除的是否都是不可见字符。 */ c=>c==='\u200b'||c==='\ufeff')
    return '移除 '+removed.length+' 个'+(zero?'零宽字符':'不可见字符')
  }
  const a=visible(original,shownOriginal), b=visible(next,shownNext)
  if(a===b && typeof original!==typeof next) return a+'（'+label(original)+' → '+label(next)+'）'
  return a+' → '+b
}
