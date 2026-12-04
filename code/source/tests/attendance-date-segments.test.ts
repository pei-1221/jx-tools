import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateWorkbench } from '../src/domain/attendance-workbench/calculate.ts'
import { dayHourMetrics } from '../src/domain/attendance-workbench/report-metrics.ts'
import { changePunchSelection } from '../src/domain/attendance-workbench/punch-selection.ts'
import { validateRoster, resolveSchedule, type Adjustment } from '../src/domain/attendance-workbench/roster.ts'
import { seconds } from '../src/domain/attendance-workbench/time.ts'
import { defaultWorkspace, type AttendanceSource } from '../src/domain/attendance-workbench/types.ts'
import type { DateSegment } from '../src/domain/attendance-workbench/date-segments.ts'

const person = {id:'A01',name:'员工甲',department:'办公室'}, date = '2026-11-02'
const work = (start:string,end:string,until:string):DateSegment => ({kind:'work',start,end,until})
const rest = (start:string,end:string):DateSegment => ({kind:'rest',start,end})
const morning = [work('09:00','11:00','11:15'),rest('11:00','18:00')]
function example(segments:DateSegment[], times:string[], four=false) {
  const base=defaultWorkspace(four), scope={by:'all' as const,value:''}
  const adjustment:Adjustment={...scope,period:'date',when:date,segments}
  const plan={groups:[{...scope,rules:base.rules}],adjustments:[adjustment]}
  const workspace={...base,roster:{name:'实例',plan}}
  const source:AttendanceSource={layout:'mapped',employees:[person],issues:[],occupiedCells:times.length,
    punches:times.map((t,i)=>({id:'p'+i,raw:t,employee:person.id,date,seconds:seconds(t),cell:'D'+(i+2)}))}
  const day=calculateWorkbench(source,'2026-11',workspace,[date])[0]
  return {day,source,workspace,plan}
}

void test('指定日期沿用原班的计划工时，单列排休，正常下班窗口以分钟为界',()=>{
  const {day,workspace}=example(morning,['09:00','11:00','11:15:59','11:16','18:00'])
  const metrics=dayHourMetrics(day,workspace)
  assert.deepEqual([metrics.expected,day.expectedSeconds,day.workedSeconds,metrics.rest,metrics.unknown],[9,2,2,7,0].map(h=>h*3600))
  assert.deepEqual(day.datePunches?.[0].session.selected.map(p=>p?.raw),['09:00','11:15:59'])
  assert.equal(day.pending,false)
})

void test('第二段缺下班卡仅待核对本段，手工改卡按时段留痕',()=>{
  const rows=[work('09:00','11:00','11:15'),rest('11:00','14:00'),work('14:00','18:00','18:15')]
  const {day,source,workspace}=example(rows,['09:00','11:00','14:00'])
  const m=dayHourMetrics(day,workspace)
  assert.deepEqual([day.workedSeconds,m.rest,m.unknown],[2,3,4].map(h=>h*3600))
  assert.equal(day.datePunches?.[0].session.pending,false)
  assert.equal(day.datePunches?.[1].session.pending,true)
  const changed=changePunchSelection(source,'2026-11',workspace,person.id,date,5,'p1','核实第一时段下班卡')
  assert.equal(changed.punchOverrides?.[0].segmentKey,day.datePunches?.[0].key)
  assert.equal(changed.punchAudit?.[0].after?.raw,'11:00')
})

void test('四卡沿用午休和中午最小间隔，日期范围外沿用普通班次',()=>{
  const {day,workspace}=example([work('09:00','18:00','18:15')],['09:00','12:00','12:03','14:00','18:00'],true)
  assert.equal(day.workedSeconds,7*3600)
  assert.deepEqual(day.selected.map(p=>p?.raw),['09:00','12:00','14:00','18:00'])
  assert.equal(resolveSchedule(workspace,person,'2026-11-03').segments,undefined)
})

void test('恢复旧规则时检查无缝衔接、覆盖范围和下班取卡终点',()=>{
  const {plan}=example(morning,['09:00','11:00'])
  const seed=plan.adjustments[0]
  for(const rows of [[work('09:00','11:00','10:59')],[morning[0],rest('11:01','18:00')],[morning[0],rest('10:59','18:00')]])
    assert.throws(()=>validateRoster({...plan,adjustments:[{...seed,segments:rows}]}))
  assert.throws(()=>example([work('09:00','11:00','11:15')],[]),/覆盖原班次/)
  assert.throws(()=>validateRoster({...plan,adjustments:[{...seed,rest:true}]}),/仅指定日期/)
})
