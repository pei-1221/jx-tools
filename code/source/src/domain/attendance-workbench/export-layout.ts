import { metricMatrix, hourMetricColumns, dayMetricColumns } from './report-metrics.ts'
import type { MetricReport } from './report-metrics.ts'
import type { Cell, ExportTable } from '../spreadsheet.ts'
import type { AttendanceSource, AttendanceWorkspace } from './types.ts'
import type { ReportSection } from '../xlsx-report.ts'
import { attendanceHeading, hourReportColumnIndices } from '../attendance-report-labels.ts'

const kinds = (headers: Cell[]) => headers.map((h) => {
  const text = String(h)
  if (/待核对天数|半天数|次数/.test(text)) return 'integer' as const
  if (/天数/.test(text)) return 'days' as const
  if (/小时|分钟|\(h\)/.test(text)) return 'hours' as const
  return 'text' as const
})

/** Read existing day totals only; do not reclassify attendance or alter web rows. */
function dayExplanation(row: Cell[], headers: Cell[]): string {
  const value = (name: string) => Number(row[headers.indexOf(name)] ?? 0)
  const leave = ['一般请假', '年假', '调休', '病假', '事假', '其他假']
    .filter((name) => value(name + '天数') > 0)
    .map((name) => name + value(name + '天数') + '天')
  const parts = [
    '应出勤' + value('应出勤天数') + '天',
    '实际出勤' + value('出勤天数') + '天（含因公外出' + value('因公外出天数') + '天）',
    '休息' + value('休息天数') + '天',
    '休假' + value('休假合计天数') + '天' + (leave.length ? '（' + leave.join('，') + '）' : ''),
  ]
  if (value('登记旷工天数')) parts.push('登记旷工' + value('登记旷工天数') + '天')
  if (value('待确认半天数')) parts.push('待确认' + value('待确认半天数') + '个半天')
  if (value('待核对天数')) parts.push('待核对' + value('待核对天数') + '天')
  return parts.join('；') + '。'
}

/** Export presentation only: source matrices and attendance decisions stay untouched. */
export function attendanceExportTables(args: {
  metadata: Cell[][]; month: string; source: AttendanceSource; w: AttendanceWorkspace
  monthlyRows: Cell[][]; summaryRows: Cell[][]; detailRows: Cell[][]; dayRows: Cell[][]
  metrics?: { hourMetrics: MetricReport; dayMetrics: MetricReport }
}): ExportTable[] {
  const { metadata, month, source, w, monthlyRows, summaryRows, detailRows, dayRows } = args
  const explainedDays = args.metrics ? metricMatrix(args.metrics.dayMetrics) : dayRows.map((row, i) => [...row.slice(0, 4), i ? dayExplanation(row, dayRows[0]) : '说明', ...row.slice(4)])
  const title = (name: string) => [[month + ' ' + name], []] as Cell[][]
  const dayPolicy = '每半天0.5天；混合半天保留小时，天数待确认；因公外出计入出勤，年假等计入休假合计。' +
    (w.rules.mode === 'two' && w.rules.lunch?.enabled ? '两卡班次按午休前后划分半天。' : '两卡班次按起止中点划分半天。')
  const instructions: Cell[][] = [
    ['JX 考勤报表 · ' + month], [], ['项目', '内容'],
    ['报表状态', metadata[0][2]],
    ...metadata.slice(1).map((row): Cell[] => [row[0], row.slice(1).map(String).join('；')]),
    ['应出勤天数', '按考勤规则的工作日历计算，具体日期设置优先；人工休息、请假、外出不改变本列。'],
    ['天数口径', dayPolicy],
    ...(args.metrics ? [...hourMetricColumns.slice(3).map(c => ['工时表 · ' + c.label, c.help]), ...dayMetricColumns.slice(3).map(c => ['天数统计 · ' + c.label, c.help])] : []),
  ]
  const calendarRows = monthlyRows.map((row, index) => index ? [...row] : row.map((cell, col) => {
    if (col < 4) return cell
    const date = String(cell)
    return date.slice(-2) + '\n' + ['日', '一', '二', '三', '四', '五', '六'][new Date(date + 'T00:00:00Z').getUTCDay()]
  }))
  const calendar: ExportTable = {
    name: '考勤明细', rows: [...title('考勤明细'), ...calendarRows],
    columnWidths: [12, 14, 16, 10, ...monthlyRows[0].slice(4).map(() => 6)],
    merges: w.rules.mode === 'four' ? source.employees.flatMap((_, i) => [0, 1, 2].map((c) =>
      ({ s: { r: 3 + i * 2, c }, e: { r: 4 + i * 2, c } }))) : [],
    report: { kind: 'calendar', columns: monthlyRows[0].length, freezeColumns: 4,
      sections: [{ headerRow: 3, endRow: 2 + monthlyRows.length, kinds: kinds(monthlyRows[0]) }],
      symbols: w.symbols },
  }
  const hourRows = title('工时表'), sections: ReportSection[] = []
  const add = (name: string | undefined, rows: Cell[][]) => {
    if (name) hourRows.push([], [name])
    const headerRow = hourRows.length + 1
    hourRows.push(...rows)
    sections.push({ titleRow: name ? headerRow - 1 : undefined, headerRow,
      endRow: hourRows.length, kinds: kinds(rows[0]) })
  }
  const hourColumns = hourReportColumnIndices(summaryRows[0])
  add(undefined, args.metrics ? metricMatrix(args.metrics.hourMetrics) : summaryRows.map((row, i) => hourColumns.map((c) => i ? row[c] : attendanceHeading(row[c]))))
  if (args.metrics) sections[0].headerRoles = [...hourMetricColumns.map(c => c.anomaly ? 'anomaly' : c.tier ? 'tier' + c.tier : 'reference'), 'reference']
  add('逐日明细', detailRows.map((row, i) => i ? [...row] : row.map(attendanceHeading)))
  add('补充记录', [['工号', '日期', '类型', '开始', '结束', '原因'], ...w.supplements.map((n): Cell[] =>
    [n.employee, n.date, n.type === '外出' ? '因公外出' : n.type === '休息日确认' ? '确认休息' : n.type, n.start, n.end, n.reason])])
  add('补充记录修改历史', [['时间', '操作', '修改前', '修改后'], ...w.journal.map((j): Cell[] =>
    [j.at, j.action, JSON.stringify(j.before ?? null), JSON.stringify(j.after ?? null)])])
  const columns = hourRows.reduce((n, row) => Math.max(n, row.length), 0)
  return [
    { name: '使用说明', rows: instructions, columnWidths: [25, 110],
      report: { kind: 'instructions', columns: 2, freezeColumns: 0,
        sections: [{ headerRow: 3, endRow: instructions.length, kinds: ['text', 'text'] }] } },
    calendar,
    { name: '工时表', rows: hourRows, columnWidths: Array.from({ length: columns }, (_, i) => i < 3 ? [12, 14, 16][i] : args.metrics && i === hourMetricColumns.length ? 90 : i === 4 && args.metrics ? 40 : 19),
      report: { kind: 'hours', columns, freezeColumns: 3, sections } },
    { name: '天数统计', rows: [...title('天数统计'), ...explainedDays],
      columnWidths: explainedDays[0].map((_, i) => i < 3 ? [12, 14, 16][i] : i === explainedDays[0].length - 1 && args.metrics ? 90 : i === 4 ? 40 : 17),
      report: { kind: 'days', columns: explainedDays[0].length, freezeColumns: 3,
        sections: [{ headerRow: 3, endRow: 2 + dayRows.length, kinds: kinds(explainedDays[0]), headerRoles: args.metrics ? [...dayMetricColumns.map(c => c.anomaly ? 'anomaly' : c.tier ? 'tier' + c.tier : 'reference'), 'reference'] : undefined }] } },
  ]
}
