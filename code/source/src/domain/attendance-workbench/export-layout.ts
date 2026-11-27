import { metricMatrix, hourMetricColumns, dayMetricColumns } from './report-metrics.ts'
import type { MetricReport } from './report-metrics.ts'
import type { Cell, ExportTable } from '../spreadsheet.ts'
import { attendanceLabel, type AttendanceSource, type AttendanceWorkspace, type Supplement } from './types.ts'
import type { ReportSection } from '../xlsx-report.ts'
import { attendanceHeading, hourReportColumnIndices } from '../attendance-report-labels.ts'

/** 选择当前报表使用的记录类型。 */
const kinds = (headers: Cell[]) => headers.map(/* 依表头区分整数、天数、工时和普通文本的导出格式。 */ (h) => {
  const text = String(h)
  if (/待核对天数|半天数|次数/.test(text)) return 'integer' as const
  if (/天数/.test(text)) return 'days' as const
  if (/小时|分钟|\(h\)/.test(text)) return 'hours' as const
  return 'text' as const
})

/** 导出修改历史时使用排休的新名称，保留原始记录中的原因、时段和其他字段。 */
function journalSnapshot(record?: Supplement): string {
  if (record?.type === '休息日确认') return JSON.stringify({ ...record, type: attendanceLabel(record.type) })
  return JSON.stringify(record ?? null)
}

/** Read existing day totals only; do not reclassify attendance or alter web rows. */
/** 生成当天状态的文字说明。 */
function dayExplanation(row: Cell[], headers: Cell[]): string {
  /** 取出报表字段对应的值。 */
  const value = (name: string) => Number(row[headers.indexOf(name)] ?? 0)
  const leave = ['一般请假', '年假', '调休', '病假', '事假', '其他假']
    .filter(/* 保留满足“value(name + '天数')大于0”的记录。 */ (name) => value(name + '天数') > 0)
    .map(/* 列出天数大于零的具体休假类型及其时长。 */ (name) => name + value(name + '天数') + '天')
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
/** 按导出选项生成工作表内容和布局。 */
export function attendanceExportTables(args: {
  metadata: Cell[][]; month: string; source: AttendanceSource; w: AttendanceWorkspace
  monthlyRows: Cell[][]; summaryRows: Cell[][]; detailRows: Cell[][]; dayRows: Cell[][]
  metrics?: { hourMetrics: MetricReport; dayMetrics: MetricReport }
}): ExportTable[] {
  const { metadata, month, w, monthlyRows, summaryRows, detailRows, dayRows } = args
  const explainedDays = args.metrics ? metricMatrix(args.metrics.dayMetrics) : dayRows.map(/* 在已有的天数统计行中插入可追溯的计算说明。 */ (row, i) => [...row.slice(0, 4), i ? dayExplanation(row, dayRows[0]) : '说明', ...row.slice(4)])
  /** 生成工作表的标题。 */
  const title = (name: string) => [[month + ' ' + name], []] as Cell[][]
  const dayPolicy = w.roster?'按每位员工当天实际生效的班次划分半天。':'每半天0.5天；混合半天保留小时，天数待确认；因公外出计入出勤，年假等计入休假合计。' +
    (w.rules.mode === 'two' && w.rules.lunch?.enabled ? '两卡班次按午休前后划分半天。' : '两卡班次按起止中点划分半天。')
  const instructions: Cell[][] = [
    ['JX 考勤报表 · ' + month], [], ['项目', '内容'],
    ['报表状态', metadata[0][2]],
    ...metadata.slice(1).map(/* 合并同一元数据条目的多段说明，保留字段名。 */ (row): Cell[] => [row[0], row.slice(1).map(String).join('；')]),
    ['应出勤天数', '按生效排班统计应出勤天数。按规则全天排休计0天；原工作日补记排休、请假或外出，保留原应出勤天数。'],
    ['天数口径', dayPolicy],
    ...(args.metrics ? [...hourMetricColumns.slice(3).map(/* 将工时指标的名称和既有口径列入工作簿说明。 */ c => ['工时表 · ' + c.label, c.help]), ...dayMetricColumns.slice(3).map(/* 将天数指标的名称和既有口径列入工作簿说明。 */ c => ['天数统计 · ' + c.label, c.help])] : []),
  ]
  const calendarRows = monthlyRows.map(/* 转换 monthlyRows 中的每一项，按索引选择对应结果。 */ (row, index) => index ? [...row] : row.map(/* 按报表类型转换展示表头，保持各列仍对应原始数据。 */ (cell, col) => {
    if (col < 4) return cell
    const date = String(cell)
    return date.slice(-2) + '\n' + ['日', '一', '二', '三', '四', '五', '六'][new Date(date + 'T00:00:00Z').getUTCDay()]
  }))
  const calendar: ExportTable = {
    name: '考勤明细', rows: [...title('考勤明细'), ...calendarRows],
    columnWidths: [12, 14, 16, 10, ...monthlyRows[0].slice(4).map(/* 为每天的考勤符号预留统一的窄列宽。 */ () => 6)],
    merges: monthlyRows.flatMap((row,i)=>i>0 && i+1<monthlyRows.length && row[0]===monthlyRows[i+1][0] ? [0,1,2].map(c=>({s:{r:i+2,c},e:{r:i+3,c}})) : []),
    report: { kind: 'calendar', columns: monthlyRows[0].length, freezeColumns: 4,
      sections: [{ headerRow: 3, endRow: 2 + monthlyRows.length, kinds: kinds(monthlyRows[0]) }],
      symbols: w.symbols },
  }
  const hourRows = title('工时表'), sections: ReportSection[] = []
  /** 将某组工时明细及其表头位置追加到当前表。 */
  const add = (name: string | undefined, rows: Cell[][]) => {
    if (name) hourRows.push([], [name])
    const headerRow = hourRows.length + 1
    hourRows.push(...rows)
    sections.push({ titleRow: name ? headerRow - 1 : undefined, headerRow,
      endRow: hourRows.length, kinds: kinds(rows[0]) })
  }
  const hourColumns = hourReportColumnIndices(summaryRows[0])
  add(undefined, args.metrics ? metricMatrix(args.metrics.hourMetrics) : summaryRows.map(/* 转换 summaryRows 中的每一项，转换各项数据。 */ (row, i) => hourColumns.map(/* 转换 hourColumns 中的每一项，按i选择对应结果。 */ (c) => i ? row[c] : attendanceHeading(row[c]))))
  if (args.metrics) sections[0].headerRoles = [...hourMetricColumns.map(/* 转换 hourMetricColumns 中的每一项，按anomaly选择对应结果。 */ c => c.anomaly ? 'anomaly' : c.tier ? 'tier' + c.tier : 'reference'), 'reference']
  add('逐日明细', detailRows.map(/* 转换 detailRows 中的每一项，按i选择对应结果。 */ (row, i) => i ? [...row] : row.map(attendanceHeading)))
  add('补充记录', [['工号', '日期', '类型', '开始', '结束', '原因'], ...w.supplements.map(/* 导出员工、日期和登记依据，作为补充记录核查明细。 */ (n): Cell[] =>
    [n.employee, n.date, attendanceLabel(n.type), n.start, n.end, n.reason])])
  add('补充记录修改历史', [['时间', '操作', '修改前', '修改后'], ...w.journal.map(/* 导出修改前后的补充登记，保留新增、修改和撤销轨迹。 */ (j): Cell[] =>
    [j.at, j.action, journalSnapshot(j.before), journalSnapshot(j.after)])])
  const columns = hourRows.reduce(/* 按最宽数据行决定工时报表需要容纳的列数。 */ (n, row) => Math.max(n, row.length), 0)
  return [
    { name: '使用说明', rows: instructions, columnWidths: [25, 110],
      report: { kind: 'instructions', columns: 2, freezeColumns: 0,
        sections: [{ headerRow: 3, endRow: instructions.length, kinds: ['text', 'text'] }] } },
    calendar,
    { name: '工时表', rows: hourRows, columnWidths: Array.from({ length: columns }, /* 按位置生成元素，按i小于3选择对应结果。 */ (_, i) => i < 3 ? [12, 14, 16][i] : args.metrics && i === hourMetricColumns.length ? 90 : i === 4 && args.metrics ? 40 : 19),
      report: { kind: 'hours', columns, freezeColumns: 3, sections } },
    { name: '天数统计', rows: [...title('天数统计'), ...explainedDays],
      columnWidths: explainedDays[0].map(/* 转换 explainedDays[0] 中的每一项，按i小于3选择对应结果。 */ (_, i) => i < 3 ? [12, 14, 16][i] : i === explainedDays[0].length - 1 && args.metrics ? 90 : i === 4 ? 40 : 17),
      report: { kind: 'days', columns: explainedDays[0].length, freezeColumns: 3,
        sections: [{ headerRow: 3, endRow: 2 + dayRows.length, kinds: kinds(explainedDays[0]), headerRoles: args.metrics ? [...dayMetricColumns.map(/* 转换 dayMetricColumns 中的每一项，按anomaly选择对应结果。 */ c => c.anomaly ? 'anomaly' : c.tier ? 'tier' + c.tier : 'reference'), 'reference'] : undefined }] } },
  ]
}
