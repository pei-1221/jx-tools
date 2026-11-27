import test from 'node:test'
import assert from 'node:assert/strict'
import { defaultWorkspace, type AttendanceSource, type AttendanceWorkspace } from '../src/domain/attendance-workbench/types.ts'
import { resolveSchedule, templateRoster, validateRoster } from '../src/domain/attendance-workbench/roster.ts'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { planTransfer, type TransferForm } from '../src/domain/attendance-workbench/shift-transfer.ts'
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
