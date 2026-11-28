import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultWorkspace, type AttendanceSource, type AttendanceWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { resolveSchedule, templateRoster, validateRoster } from '../src/domain/attendance-workbench/roster.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { planTransfer, previewTransferGroups, getTransferBands, scheduledParts, type TransferForm, type TransferGroupForm } from '../src/domain/attendance-workbench/shift-transfer.ts'
import { makeMetricReports } from '../src/domain/attendance-workbench/report-metrics.ts'
import { dayCountResult } from '../src/domain/attendance-workbench/day-counts.ts'

import { makeAttendanceReports } from '../src/domain/attendance-workbench/reports.ts'

const employee={id:'01',name:'张三',department:'业务部'},from='2026-10-23',to='2026-10-24'
function project(){const w=defaultWorkspace();w.rules.restWeekdays=[6];return {...w,roster:{name:'排班',plan:{groups:[{by:'all' as const,value:'',rules:w.rules}],adjustments:[]}}}}
function fixture(form:Partial<TransferForm>,a:number[],b:number[]){
  const w:AttendanceWorkspace=project(),draft={from,to,whole:false,start:'14:00',end:'18:00',newStart:'14:00',newEnd:'18:00',...form}
  const transfer=planTransfer(draft,[employee],(e,d)=>resolveSchedule(w,e,d),'pair')
  w.roster!.plan.transfers=[transfer]
  const source:AttendanceSource={layout:'mapped',occupiedCells:4,issues:[],employees:[employee],punches:[a,b].flatMap((arr,i)=>arr.map((h,k)=>({id:i+'-'+k,employee:employee.id,date:i?to:from,seconds:h*3600,raw:String(h),cell:'A'+k})))}
  const days=calculateWorkbench(source,'2026-10',w)
  return {w,source,days,pair:days.filter(d=>d.date===from||d.date===to),reports:makeMetricReports(source,days,'2026-10',w)}
}
void test('同时时段只改日期，工时、天数和个人调休分别计算',()=>{
  const {w,pair,reports}=fixture({},[9,12],[14,18])
  assert.deepEqual(pair.map(d=>[d.expectedSeconds,d.workedSeconds,d.pending]),[[10800,10800,false],[14400,14400,false]])
  assert.deepEqual(pair.map(d=>dayCountResult(d,w).counts.slice(0,3)),[[0.5,0.5,0],[0.5,0.5,0]])
  assert.equal(reports.dayMetrics.rows[0].expected,26)
  assert.equal(reports.hourMetrics.rows[0].expected,182)
  assert.equal(templateRoster(w.roster!.plan).transfers,undefined)
  validateRoster(JSON.parse(JSON.stringify(w.roster!.plan)))
})
void test('跨时段调成三小时，保留半天天数；缺卡继续待核对',()=>{
  const {w,pair,reports}=fixture({newStart:'09:00',newEnd:'12:00'},[9,12],[9])
  assert.equal(pair[1].expectedSeconds,10800);assert.equal(pair[1].pending,true)
  assert.equal(dayCountResult(pair[1],w).counts[1],0);assert.equal(reports.hourMetrics.rows[0].expected,181)
})
void test('整班保留四个取卡点及午休',()=>{
  const {pair}=fixture({whole:true},[],[9,12,14,18])
  assert.deepEqual(pair.map(d=>[d.expectedSeconds,d.workedSeconds]),[[0,0],[25200,25200]])
  assert.equal(pair[1].dayRules!.mode,'four')
})
void test('调出班中一段后按剩余三段取卡',()=>{
  const {pair,reports}=fixture({start:'15:00',end:'16:00',newStart:'10:00',newEnd:'11:00'},[9,12,14,15,16,18],[10,11])
  assert.equal(pair[0].workedSeconds,21600);assert.equal(pair[1].workedSeconds,3600)
  assert.equal(reports.hourMetrics.rows[0].expected,182);assert.equal(reports.dayMetrics.rows[0].expected,26)
})
void test('多人中已有排班会标明员工，撤销后两天恢复',()=>{
  const {w}=fixture({},[9,12],[14,18])
  const other={...employee,name:'王五',id:'05'}
  w.roster!.plan.adjustments.push({by:'employee',value:other.id,period:'date',when:to,start:'09:00'})
  const original=w.roster!.plan.transfers![0]
  delete w.roster!.plan.transfers
  assert.throws(()=>planTransfer(original,[employee,other],(e,d)=>resolveSchedule(w,e,d),'x'),/王五/)
  assert.equal(resolveSchedule(w,employee,from).rest,false);assert.equal(resolveSchedule(w,employee,to).rest,true)
})

void test('同月包含单段和三段时，导出明细的所有行与列头对齐',()=>{
  const {w,source,days}=fixture({start:'15:00',end:'16:00',newStart:'10:00',newEnd:'11:00'},[9,12,14,15,16,18],[10,11])
  const {detailRows,monthlyRows}=makeAttendanceReports(source,days,'2026-10',w)
  assert.ok(detailRows.length > 1)
  assert.ok(detailRows.every(row=>row.length === detailRows[0].length))
  assert.ok(monthlyRows.length >= 4)
})

const morning = {start:'09:00',end:'11:00',newStart:'14:00',newEnd:'16:00'}
const afternoon = {start:'14:00',end:'17:00',newStart:'09:00',newEnd:'12:00'}
const specific:TransferGroupForm={from,to,whole:false,bands:[afternoon,morning]}
const whole:TransferGroupForm={from:'2026-10-09',to:'2026-10-10',whole:true,bands:[]}
const other={id:'02',name:'李四',department:'财务部'}

void test('整班和多时段一次预览，按人保留有效区间和表单顺序，各组独立撤销',()=>{
  const w:AttendanceWorkspace=project()
  const resolver=(p:typeof employee,d:string)=>resolveSchedule(w,p,d)
  const result=previewTransferGroups([whole,specific],[employee,other],resolver,'2026-10')
  assert.equal(result.ready,true)
  const [first,second]=result.groups.map((row,index)=>({...row.transfer!,id:'saved-'+index}))
  assert.equal(second.members.length,2)
  assert.deepEqual(second.members[0].out.map(p=>p.span),[[9*3600,11*3600],[14*3600,17*3600]])
  assert.deepEqual(second.members[1].add.map(p=>p.span),[[9*3600,12*3600],[14*3600,16*3600]])
  assert.deepEqual(getTransferBands(second),[afternoon,morning])
  assert.deepEqual(getTransferBands(first),[])
  w.roster!.plan.transfers=[first,second]
  validateRoster(JSON.parse(JSON.stringify(w.roster!.plan)))
  const remaining=scheduledParts(resolver(employee,from))
  assert.deepEqual(remaining.map(p=>p.span),[[11*3600,12*3600],[17*3600,18*3600]])
  w.roster!.plan.transfers=[second]
  assert.equal(resolver(other,whole.to).rest,true)
  assert.deepEqual(scheduledParts(resolver(employee,from)),remaining)
})

void test('重叠在同组与跨组均定位；多人中任一冲突不产生部分员工记录',()=>{
  const w:AttendanceWorkspace=project(),resolve=(p:typeof employee,d:string)=>resolveSchedule(w,p,d)
  const one={...specific,bands:[morning]}
  const sameSource={...specific,bands:[morning,{...afternoon,start:'10:00'}]}
  const sameTarget={...specific,bands:[morning,{...afternoon,newEnd:'15:00'}]}
  for(const [form,error] of [[sameSource,/调出时段重叠/],[sameTarget,/调入时段重叠/]] as const){
    const preview=previewTransferGroups([form],[employee],resolve,'2026-10')
    assert.match(preview.groups[0].error!,error)
    assert.equal(preview.ready,false)
  }
  const preview=previewTransferGroups([one,{...one,to:'2026-10-31'}],[employee,other],resolve,'2026-10')
  assert.match(preview.groups[1].error!,/张三.*与另一组调班重叠/)
  assert.equal(preview.ready,false)
  w.roster!.plan.adjustments.push({by:'employee',value:other.id,period:'date',when:to,start:'09:00'})
  const two=previewTransferGroups([one],[employee,other],resolve,'2026-10')
  assert.match(two.groups[0].error!,/李四/)
  assert.equal(two.groups[0].transfer,undefined)
})

void test('未填、跨月、旧项目及独立保存后再编辑',()=>{
  const w:AttendanceWorkspace=project(),resolve=(p:typeof employee,d:string)=>resolveSchedule(w,p,d)
  let p=previewTransferGroups([{...whole,to:''},specific],[employee],resolve,'2026-10')
  assert.equal(p.ready,false);assert.equal(p.groups[0].incomplete,true);assert.ok(p.groups[1].transfer)
  p=previewTransferGroups([{...whole,to:'2026-11-10'}],[employee],resolve,'2026-10')
  assert.match(p.groups[0].error!,/当前考勤月份/)
  const legacy=planTransfer({...morning,from,to,whole:false},[employee],resolve,'v21')
  delete legacy.bands
  assert.deepEqual(getTransferBands(legacy),[morning])
  w.roster!.plan.transfers=[legacy]
  validateRoster(JSON.parse(JSON.stringify(w.roster!.plan)))
  const chained:TransferGroupForm={from:to,to:'2026-10-31',whole:true,bands:[]}
  p=previewTransferGroups([chained],[employee],resolve,'2026-10',[legacy])
  assert.match(p.groups[0].error!,/另一组调班重叠/)
  w.roster!.plan.transfers=[]
  const updated=previewTransferGroups([specific],[employee],resolve,'2026-10').groups[0].transfer!
  assert.deepEqual(getTransferBands(updated),[afternoon,morning])
})

void test('同对日期移动两个不连续时段，真实卡点按剩余区间和目标区间计算',()=>{
  const {w,days,source,pair,reports}=fixture({bands:[morning,afternoon]},[11,12,17,18],[9,12,14,16])
  assert.deepEqual(pair.map(d=>[d.expectedSeconds,d.workedSeconds,d.pending]),[[7200,7200,false],[18000,18000,false]])
  assert.equal(reports.hourMetrics.rows[0].expected,182)
  assert.equal(reports.dayMetrics.rows[0].expected,26)
  const {detailRows}=makeAttendanceReports(source,days,'2026-10',w)
  assert.ok(detailRows.every(row=>row.length===detailRows[0].length))
})

void test('相邻调入时段合并取卡，不要求在连续出勤的中间重复打卡',()=>{
  const bands=[
    {...morning,newStart:'09:00',newEnd:'11:00'},
    {...afternoon,newStart:'11:00',newEnd:'14:00'},
    {start:'17:00',end:'18:00',newStart:'15:00',newEnd:'16:00'},
  ]
  const {pair,reports}=fixture({bands},[11,12],[9,14,15,16])
  assert.deepEqual(pair[1].dayRules!.transferParts!.map(p=>p.span),[[9*3600,14*3600],[15*3600,16*3600]])
  assert.equal(pair[1].pending,false);assert.equal(pair[1].workedSeconds,6*3600)
  assert.equal(reports.hourMetrics.rows[0].expected,182);assert.equal(reports.dayMetrics.rows[0].expected,26)
})

void test('恢复旧整班记录后按当前规则调动，明细、天数和工时沿用相同班次', () => {
  const {w, source} = fixture({whole:true}, [9], [9,12,14,18])
  const scenarios = [
    {mode:'four', lunch:false, hours:7, labels:['上午','下午']},
    {mode:'two', lunch:true, hours:8, labels:['全天']},
    {mode:'two', lunch:false, hours:9, labels:['全天']},
  ] as const
  for (const scenario of scenarios) {
    const restored: AttendanceWorkspace = JSON.parse(JSON.stringify(w))
    const rules = {...restored.rules, mode:scenario.mode, lunch:{enabled:scenario.lunch,start:'12:00',end:'13:00'}}
    restored.rules = rules
    restored.roster!.plan.groups[0].rules = rules
    const days = calculateWorkbench(source, '2026-10', restored)
    const out = days.find(day => day.date === from)!
    const incoming = days.find(day => day.date === to)!
    assert.deepEqual([out.expectedSeconds,out.workedSeconds], [0,0])
    assert.ok(out.pending)
    assert.deepEqual([incoming.expectedSeconds,incoming.workedSeconds], [scenario.hours * 3600,scenario.hours * 3600])
    const report = makeAttendanceReports(source,days,'2026-10',restored)
    assert.deepEqual(report.monthlyRows.filter(row => row[0] === employee.id).map(row => row[3]), scenario.labels)
    assert.equal(report.dayMetrics.rows[0].expected, 26)
    assert.equal(report.hourMetrics.rows[0].expected, 26 * scenario.hours)
  }
})
