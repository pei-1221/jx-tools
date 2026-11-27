import { calculateWorkbench } from '../domain/attendance-workbench/calculate.ts'
import { makeAttendanceReports } from '../domain/attendance-workbench/reports.ts'
import { validateRules } from '../domain/attendance-workbench/rules.ts'
import type { AttendanceSource, AttendanceWorkspace, Employee, Rules } from '../domain/attendance-workbench/types.ts'
import type { DataVersion } from '../domain/project.ts'
import type { ExportTable } from '../domain/spreadsheet.ts'
import { replayQuery, validateQueryPlan, type Query } from '../cleaning/table-query.ts'

export type ShiftGroup = { by: 'all'|'department'|'employee'; value: string; rules: Rules }
/** 匹配优先级为员工、部门、全体。未匹配时列出员工，避免漏人后领取报表。 */
export function groupedReports(groups: ShiftGroup[], source: AttendanceSource, month: string, workspace: AttendanceWorkspace) {
  if (source.issues.length) throw Error('请先修正当前考勤表的导入问题。')
  const match = new Map(groups.map(group=>[JSON.stringify([group.by,group.value]),group]))
  if (match.size !== groups.length) throw Error('同一适用范围有多套规则，请先核对。')
  const buckets = new Map<ShiftGroup,Employee[]>(), missing: string[] = []
  for (const employee of source.employees) {
    const group = match.get(JSON.stringify(['employee',employee.id])) ?? match.get(JSON.stringify(['department',employee.department])) ?? match.get(JSON.stringify(['all','']))
    if (!group) { missing.push(employee.name);continue }
    const bucket=buckets.get(group) ?? []
    bucket.push(employee); buckets.set(group,bucket)
  }
  if (missing.length) throw Error('还有 '+missing.length+' 人未匹配班次：'+missing.slice(0,5).join('、')+'。请补齐规则后再领取。')
  const tables: ExportTable[] = [], indexRows: string[][] = [['报表组','匹配范围','本次员工数']]
  let draft = false
  for (const [group,employees] of buckets) {
    const ids = new Set(employees.map(e=>e.id))
    const subset = {...source,employees,punches:source.punches.filter(p=>ids.has(p.employee))}
    const current:AttendanceWorkspace = {...workspace,rules:{...group.rules,workDates:workspace.rules.workDates,restDates:workspace.rules.restDates},
      supplements:workspace.supplements.filter(n=>ids.has(n.employee)),punchOverrides:workspace.punchOverrides?.filter(p=>ids.has(p.employee)),
      punchAudit:workspace.punchAudit?.filter(p=>ids.has(p.employee)),journal:workspace.journal.filter(j=>ids.has((j.after ?? j.before)?.employee ?? ''))}
    validateRules(current.rules)
    const results = calculateWorkbench(subset,month,current)
    const reports = makeAttendanceReports(subset,results,month,current)
    draft ||= reports.draft
    const number = String(indexRows.length)
    indexRows.push([number,(group.by==='all'?'全体':group.by==='employee'?'工号 ':'部门 ')+group.value,String(employees.length)])
    for (const table of reports.reportSheets) tables.push({...table,name:buckets.size===1?table.name:number+'-'+table.name})
  }
  if (!tables.length) throw Error('本月没有可处理的员工。')
  if(buckets.size>1) tables.unshift({name:'班次索引',rows:indexRows})
  return {tables,draft}
}
/** 把关联工作表的本次编号改为表名。行级人工决定必须在新数据中重新核对。 */
export function cleaningTemplate(plan:Query[], sheets:DataVersion[]) {
  validateQueryPlan(plan)
  if (!plan.length) throw Error('请先应用至少一个清洗步骤。')
  return plan.map(step=>{
    const next={...step}
    delete next.keepRows; delete next.decisions
    // 新表中遇到需要人工处理的原值时停止；旧表的逐行豁免不继承。
    next.review=false
    if(step.action==='tables') {
      const source=sheets.find(s=>s.id===step.sheet)
      if(!source)throw Error('请先核对关联工作表。')
      next.sheet=source.sheetName
    }
    return next
  })
}
/** 只按唯一表名重绑定跨表步骤，缺表、重名或字段变化时停止并保留次数。 */
export function applyCleaningTemplate(plan:Query[], input:DataVersion, sheets:DataVersion[]) {
  const mapped=plan.map(step=>{
    if(step.action!=='tables')return step
    const options=sheets.filter(sheet=>sheet.sheetName===step.sheet && sheet.id!==input.id)
    if(options.length!==1)throw Error('请核对关联表「'+step.sheet+'」，本项目需要唯一同名工作表。')
    return {...step,sheet:options[0].id}
  })
  return replayQuery(input,mapped,sheets,true)
}
