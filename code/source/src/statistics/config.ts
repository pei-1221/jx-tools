import { dateText } from '../domain/attendance-data.ts'
import type { Cell } from '../domain/spreadsheet.ts'
import type { DataVersion, SummaryState } from '../domain/project.ts'

export const labels={sum:'金额合计',count:'记录条数',unique:'去重计数',avg:'平均金额',min:'最小金额',max:'最大金额',share:'金额占比',mom:'环比增长率',yoy:'同比增长率'}
export type Metric=keyof typeof labels
export type Config={ rows:number[]; column:number; amount:number; date:number; distinct:number; metrics:Metric[]; cross:boolean; basis:'row'|'column'|'all';
 filters:{field:number;values:string[]}[]; months:string[]|null; sort:{id:string;direction:1|-1}|null }
export type Sheet=Pick<DataVersion,'rows'|'footerRows'|'sourceRows'|'date1904'>
/** 仅将明确匹配的常见字段用于初始设置，旧项目优先沿用已选择的列。 */
export function initialConfig(sheet:Sheet,old?:SummaryState['config']):Config{
 const heads=(sheet.rows[0]??[]).map(String)
 const find=(pattern:RegExp)=>heads.findIndex(v=>pattern.test(v.trim()))
 const legacy=old?.group!==undefined&&old.group!==''&&old.amount!==''
 const amount=legacy?Number(old.amount):find(/金额|费用合计|实际支出|收入额|支出额/)
 const date=legacy?-1:find(/日期|月份|年月/)
 const distinct=find(/报销人|员工号|姓名|人员/)
 const group=legacy?Number(old.group):find(/部门|类别|分类|科目|项目名称/)
 const fallback=heads.findIndex((_,i)=>i!==amount&&i!==date)
 const row=group>=0?group:fallback>=0?fallback:0
 return {rows:[row],column:date===row?-1:date,amount,date,distinct,metrics:amount<0?['count']:date<0?['sum','count']:['sum','count','mom'],cross:false,basis:'column',filters:[],months:null,sort:null}
}
/** 在恢复项目和执行计算前校验维度、指标和数据筛选的合法范围。 */
export function validateConfig(value:unknown,width:number): asserts value is Config{
 const c=value as Config
 const valid=(v:unknown)=>Number.isInteger(v)&&Number(v)>=0&&Number(v)<width
 if(!c||!Array.isArray(c.rows)||!c.rows.length||!c.rows.every(valid)||new Set(c.rows).size!==c.rows.length||
  ![c.column,c.amount,c.date,c.distinct].every(v=>v===-1||valid(v))||c.rows.includes(c.column)||
  !Array.isArray(c.metrics)||!c.metrics.length||!c.metrics.every(k=>Object.hasOwn(labels,k))||new Set(c.metrics).size!==c.metrics.length||
  typeof c.cross!=='boolean'||(c.cross&&c.column<0)||!['row','column','all'].includes(c.basis)||
  !Array.isArray(c.filters)||c.filters.some(f=>!f||!valid(f.field)||!Array.isArray(f.values)||!f.values.every(v=>typeof v==='string'))||
  !(c.months===null||Array.isArray(c.months)&&c.months.every(m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m)))||
  !(c.sort===null||c.sort&&typeof c.sort.id==='string'&&[1,-1].includes(c.sort.direction)))throw Error('统计字段或筛选设置无效。')
 if(c.metrics.some(m=>m!=='count'&&m!=='unique')&&c.amount<0)throw Error('请选择金额字段。')
 if(c.metrics.includes('unique')&&c.distinct<0)throw Error('请选择去重字段。')
 if(c.metrics.some(m=>m==='mom'||m==='yoy')&&c.date<0)throw Error('计算同比或环比需要日期字段。')
}
/** 日期列接受年月、有效日期及工作簿原有日期系统的序列值。 */
export function monthOf(v:Cell,date1904:boolean){
 const s=String(v??'').trim(),m=/^(\d{4})[-/.年](0?[1-9]|1[0-2])月?$/.exec(s)
 if(m)return m[1]+'-'+m[2].padStart(2,'0')
 return dateText(typeof v==='string'?s.split(/[T ]/)[0]:v,date1904).slice(0,7)
}
/** 按自然月移动，跨年时沿用同一计算口径。 */
export function shiftMonth(month:string,by:number){
 const [y,m]=month.split('-').map(Number)
 const n=y*12+m-1+by
 return Math.floor(n/12)+'-'+String((n%12+12)%12+1).padStart(2,'0')
}
