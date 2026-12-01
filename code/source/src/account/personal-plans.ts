import { reuseTemplates, type ProjectSpace } from '../domain/local-project'
import { queryLabels, type Query } from '../cleaning/table-query'
import type { ShiftGroup, Scope } from '../domain/attendance-workbench/roster'
import { singleLabel, sourceDates, transferItem, type SavedPlan, type Single } from '../membership/single-arrangements'

export type Category = 'cleaning' | 'attendance'
export type Outline = { title: string; lines: string[] }
export type Plan = { name: string; outline: Outline[] | null }
const week = ['周日','周一','周二','周三','周四','周五','周六']

function scopeText(scope: Scope) {
  return scope.by === 'all' ? '全体员工' : (scope.by === 'employee' ? '工号 ' : '部门 ') + scope.value
}

function regular(group: ShiftGroup): Outline {
  const r = group.rules
  const days = [1,2,3,4,5,6,0].filter(d => !r.restWeekdays.includes(d))
  const daysText = days.join() === '1,2,3,4,5' ? '周一至周五' : days.map(d => week[d]).join('、') || '无'
  const t = r.points.map(p => p.scheduled.slice(0,5))
  const four = r.mode === 'four'
  return { title: '常规班次 · ' + scopeText(group), lines: [
    '工作日　' + daysText, '打卡方式　' + (four ? '四次打卡' : '两次打卡'),
    '班次　' + (four ? t[0]+'–'+t[1]+' / '+t[2]+'–'+t[3] : t[0]+'–'+t[3])
  ] }
}

function single(item: Single): Outline {
  const s = singleLabel(item, [])
  return {title: s.kind+' · '+sourceDates(item).join(' → '), lines: [s.scope,s.work]}
}

/** 面板只读当前账号的方案快照；旧考勤方案可能直接保存为班次数组。 */
function attendance(saved: SavedPlan | ShiftGroup[]): Outline[] {
  if (Array.isArray(saved)) return saved.map(regular)
  return [
    ...saved.groups.map(regular),
    ...saved.adjustments.map(r => r.period === 'date' ? single({kind:'date',rules:[r]}) : ({
      title: '每'+week[Number(r.when)]+' · '+scopeText(r),
      lines: [r.rest ? '全天排休' : (r.start || '沿用')+'–'+(r.end || '沿用')]
    })),
    ...(saved.transfers || []).map(t => single(transferItem(t))),
    ...(saved.singles || []).map(single)
  ]
}

function cleaning(steps: Query[]): Outline[] {
  return steps.map(q => {
    const action = q.action === 'type' ? ({number:'文本转数字',date:'统一日期格式'}[q.mode as 'number'|'date'] || '转为文本') : queryLabels[q.action]
    if (!action) throw Error('无法识别此步骤')
    const detail = q.action === 'removeTailRows' ? q.value+' 行' : q.columns.join('、') || q.target
    return {title: action, lines: detail ? [detail] : []}
  })
}

function outlines<T>(items: Record<string,T>, describe: (value:T)=>Outline[]): Plan[] {
  return Object.entries(items).map(([name,value]) => {
    try { return {name,outline:describe(value)} }
    catch { return {name,outline:null} }
  })
}

export async function readPlans(space: ProjectSpace, category: Category) {
  if (category === 'cleaning') return outlines(await reuseTemplates<Query[]>(space,category),cleaning)
  return outlines(await reuseTemplates<SavedPlan | ShiftGroup[]>(space,category),attendance)
}
