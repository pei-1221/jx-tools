import { add, decimal, exportableAmount, type Decimal } from '../domain/statistics.ts'
import type { Cell, ExportDates } from '../domain/spreadsheet.ts'
import { checkTableShape } from '../domain/resource-limits.ts'
import { labels, monthOf, shiftMonth, validateConfig, type Config, type Metric, type Sheet } from './config.ts'

type Axis=[number,string][]
type Bucket={sum:Decimal;count:number;min:number;max:number;distinct:Set<string>}
export type Column={id:string;label:string;title:string;field?:number;metric?:Metric;block:string|null}
type RecordRow={index:number;month:string}
export type Report=ReturnType<typeof makeReport>
const zero={units:0n,places:0}
/** 同一字段值呈现在表格和筛选器中时使用同一文本。 */
export function fieldValue(sheet:Sheet,index:number,field:number,date:number){
 const v=sheet.rows[index][field]??null
 return field===date?monthOf(v,sheet.date1904):String(v??'')
}
const key=(axis:Axis)=>JSON.stringify(axis)
const rowCol=(r:Axis,col:number,v:string|null):Axis=>v===null?r:[...r,[col,v]]
const empty=():Bucket=>({sum:zero,count:0,min:Infinity,max:-Infinity,distinct:new Set()})
/** 在同一次扫描中累计明细、行合计、列合计及全表合计。 */
function accumulate(map:Map<string,Bucket>,id:string,amount:Decimal,n:number,distinct:string){
 let b=map.get(id)
 if(!b){b=empty();map.set(id,b)}
 b.count++;b.sum=add(b.sum,amount);b.min=Math.min(b.min,n);b.max=Math.max(b.max,n)
 if(distinct)b.distinct.add(distinct)
}
/** 所有汇总先使用精确十进制求和，显示范围单独决定本期，比较基数来自筛选后的完整范围。 */
export function makeReport(sheet:Sheet,c:Config){
 const heads=sheet.rows[0]??[];validateConfig(c,heads.length)
 const title=(i:number)=>String(heads[i]??'').trim()||'第 '+(i+1)+' 列'
 const filters=c.filters.map(f=>({field:f.field,allowed:new Set(f.values)})),shown=c.months&&new Set(c.months)
 const buckets=new Map<string,Bucket>(),history=new Map<string,Decimal>()
 const axes=new Map<string,Axis>(),blockSet=new Set<string>(),monthSet=new Set<string>(),available=new Set<string>()
 const pool:RecordRow[]=[],visible:RecordRow[]=[]
 const end=sheet.rows.length-(sheet.footerRows??0)
 const compare=c.metrics.includes('mom')||c.metrics.includes('yoy')
 for(let index=1;index<end;index++){
  const row=sheet.rows[index]
  if(row.every(v=>v===null||v===''))continue
  const source=sheet.sourceRows[index-1]||index+1
  let month=''
  if(filters.some(f=>f.field!==c.date&&!f.allowed.has(String(row[f.field]??''))))continue
  if(c.date>=0){try{month=monthOf(row[c.date]??null,sheet.date1904)}catch{throw Error('第 '+source+' 行日期无效，请核对日期字段。')}}
  if(filters.some(f=>f.field===c.date&&!f.allowed.has(month)))continue
  const amount=c.amount<0?zero:decimal(row[c.amount]);if(!amount)throw Error('第 '+source+' 行金额为空或不是数值，请核对金额字段。')
  const value=(i:number)=>i===c.date?month:String(row[i]??'')
  const r:Axis=c.rows.map(i=>[i,value(i)]),v=c.column<0?null:value(c.column),col:Axis=v===null?[]:[[c.column,v]],cell=rowCol(r,c.column,v)
  const scopes=[[],r,...(col.length?[col,cell]:[])] as Axis[]
  if(compare){
   const ids=new Set(scopes.map(a=>key(a.filter(([i])=>i!==c.date))))
   for(const id of ids){const h=JSON.stringify([id,month]);history.set(h,add(history.get(h)??zero,amount))}
  }
  pool.push({index,month});if(month)available.add(month)
  if(month&&shown&&!shown.has(month))continue
  visible.push({index,month});if(month)monthSet.add(month)
  if(v!==null)blockSet.add(v)
  const axis=c.cross?r:cell;axes.set(key(axis),axis)
  const distinct=c.distinct<0?'':String(row[c.distinct]??'').trim()
  for(const scope of scopes)accumulate(buckets,key(scope),amount,Number(row[c.amount]??0),distinct)
 }
 const dims=c.cross||c.column<0?c.rows:[...c.rows,c.column]
 const blocks:(string|null)[]=c.cross?[...Array.from(blockSet).sort(),null]:[null]
 const columns:Column[]=dims.map(field=>({id:'field:'+field,field,label:title(field),title:title(field),block:null}))
 checkTableShape(axes.size+2,dims.length+blocks.length*c.metrics.length,'统计结果')
 for(const block of blocks)for(const metric of c.metrics){
  const label=metric==='unique'?title(c.distinct)+'去重数':labels[metric]
  columns.push({id:JSON.stringify([block,metric]),label,title:c.cross?(block??'合计')+' · '+label:label,metric,block})
 }
 const months=Array.from(monthSet).sort()
 function getScope(axis:Axis,col:Column){return c.cross?rowCol(axis,c.column,col.block):axis}
 function denominator(axis:Axis){return axis.filter(([i])=>c.basis==='row'?c.rows.includes(i):c.basis==='column'?i===c.column:false)}
 function referenceMonths(axis:Axis,metric:Metric){
  const month=axis.find(([i])=>i===c.date)?.[1]
  return (month?[month]:months).map(m=>shiftMonth(m,metric==='yoy'?-12:-1))
 }
 function result(axis:Axis,metric:Metric):Cell{
  const b=buckets.get(key(axis))
  if(metric==='count'||metric==='unique')return (metric==='count'?b?.count:b?.distinct.size)??0
  if(!b)return null
  const total=exportableAmount(b.sum)
  switch(metric){
   case 'sum':return total
   case 'avg':return total/b.count
   case 'min':return b.min
   case 'max':return b.max
   case 'share':{const base=exportableAmount(buckets.get(key(denominator(axis)))?.sum??zero);return base?total/base:'分母为 0'}
   default:{
    const id=key(axis.filter(([i])=>i!==c.date));let before=zero
    for(const m of referenceMonths(axis,metric)){
     const amount=history.get(JSON.stringify([id,m]));if(!amount)return metric==='mom'?'缺少上期数据':'缺少同期数据'
     before=add(before,amount)
    }
    const base=exportableAmount(before);return base?(total-base)/base:'对比期为 0'
   }
  }
 }
 const collator=new Intl.Collator('zh-CN',{numeric:true})
 const sorted=Array.from(axes.values()).sort((a,b)=>{for(let i=0;i<a.length;i++){const d=collator.compare(a[i][1],b[i][1]);if(d)return d}return 0})
 function values(axis:Axis,total=false){return columns.map((col,i)=>col.metric?result(getScope(axis,col),col.metric):total?(i?'':'总计'):(axis[i]?.[1]||'（空白）'))}
 const lines=sorted.map(axis=>({axis,values:values(axis)}))
 const si=columns.findIndex(col=>col.id===c.sort?.id)
 if(si>=0&&c.sort) {
  const dir=c.sort.direction
  lines.sort((a,b)=>{const x=a.values[si],y=b.values[si]
   if(columns[si].metric){if(typeof x!=='number')return typeof y==='number'?1:0;if(typeof y!=='number')return -1;return (x-y)*dir}
   return collator.compare(String(x),String(y))*dir})
 }
 const grid=[columns.map(col=>col.title),...lines.map(l=>l.values),values([],true)]
 const grand=buckets.get('[]')??empty()
 /** 点击数值时才检索关联明细，不为所有结果单元格复制源记录。 */
 function details(axis:Axis,col:Column,reference:boolean){
  let scope=getScope(axis,col),list=visible
  if(reference&&col.metric==='share')scope=denominator(scope)
  else if(reference&&col.metric){const prior=new Set(referenceMonths(scope,col.metric));scope=scope.filter(([i])=>i!==c.date);list=pool.filter(r=>prior.has(r.month))}
  return list.filter(({index,month})=>scope.every(([i,v])=>(i===c.date?month:String(sheet.rows[index][i]??''))===v)).map(r=>r.index)
 }
 return {columns,lines,blocks,grid,available:Array.from(available).sort(),months,poolCount:pool.length,visibleCount:visible.length,sum:exportableAmount(grand.sum),distinctCount:grand.distinct.size,details}
}
/** 保留可复算的数字，给工作簿百分比和金额列设置相应显示格式。 */
export function displayValue(value:Cell,col:Column){
 if(typeof value!=='number')return String(value??'—')
 if(col.metric==='share'||col.metric==='mom'||col.metric==='yoy')return (value*100).toFixed(2)+'%'
 if(col.metric==='count'||col.metric==='unique')return String(value)
 return value.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2})
}
export function reportFormats(report:Report):ExportDates{
 const cells:ExportDates['cells']=[]
 report.columns.forEach((col,j)=>{
  if(!col.metric||col.metric==='count'||col.metric==='unique')return
  const format=['share','mom','yoy'].includes(col.metric)?'0.00%':'#,##0.00'
  for(let i=1;i<report.grid.length;i++)if(typeof report.grid[i][j]==='number')cells.push([i,j,format,displayValue(report.grid[i][j],col)])
 })
 return {date1904:false,cells}
}
