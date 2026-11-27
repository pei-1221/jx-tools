import type { Config, Sheet } from './config.ts'
import { monthOf, shiftMonth, validateConfig } from './config.ts'
export type StatTemplate={headers:string[];config:Config;anchor:string}
/** 取本次文件最后一个自然月，用来平移模板指定的展示期间。 */
function anchor(sheet:Sheet,date:number){
 if(date<0)return ''
 let last=''
 for(let i=1;i<sheet.rows.length-(sheet.footerRows??0);i++){
  const value=sheet.rows[i][date]
  if(value==null||value==='')continue
  try{const month=monthOf(value,sheet.date1904);if(month>last)last=month}catch{ /* 汇总器对纳入范围的无效日期给出源行号。 */ }
 }
 return last
}
/** 只存统计配置与表头，原始数据和结果明细均不进入模板。 */
export function captureTemplate(input:Sheet,config:Config):StatTemplate{
 const t={headers:input.rows[0].map(v=>String(v??'').trim()),config,anchor:anchor(input,config.date)}
 bindTemplate(t,input)
 return t
}
/** 逐个按表头重绑定，拒绝缺列和重名；跨月保留相对月份和排序。 */
export function bindTemplate(t:StatTemplate,sheet:Sheet):Config{
 validateConfig(t.config,t.headers.length)
 const headers=sheet.rows[0].map(v=>String(v??'').trim()),original=t.config
 function field(i:number){
  if(i<0)return -1
  const name=t.headers[i],j=headers.indexOf(name)
  if(!name||j<0||headers.lastIndexOf(name)!==j||t.headers.indexOf(name)!==t.headers.lastIndexOf(name))throw Error('无法唯一匹配字段「'+(name||'空表头')+'」，请核对工作表。')
  return j
 }
 const date=field(original.date),last=anchor(sheet,date)
 const ordinal=(m:string)=>Number(m.slice(0,4))*12+Number(m.slice(5))
 const offset=t.anchor&&last?ordinal(last)-ordinal(t.anchor):0
 const shifted=(m:string)=>shiftMonth(m,offset)
 const c:Config={...original,rows:original.rows.map(field),column:field(original.column),amount:field(original.amount),distinct:field(original.distinct),date,
  filters:original.filters.map(f=>({field:field(f.field),values:f.field===original.date?f.values.map(shifted):f.values})),months:original.months?.map(shifted)??null}
 if(c.sort){
  let id=c.sort.id
  if(id.startsWith('field:'))id='field:'+field(Number(id.slice(6)))
  else if(original.cross&&original.column===original.date){const [block,metric]=JSON.parse(id);id=JSON.stringify([block===null?null:shifted(block),metric])}
  c.sort={...c.sort,id}
 }
 validateConfig(c,headers.length);return c
}
