import { SSF } from 'xlsx'
import {
  buildAttendanceDays,
  classifyAttendance,
  clockMinutes,
  exportMonthlyAttendance,
  selectAttendanceCards,
} from './attendance.ts'
import type { AttendanceDay, AttendanceSettings } from './attendance.ts'
import { dataRows } from './project.ts'
import type { AttendanceConfig, AttendanceMapping, AttendanceState, DataVersion } from './project.ts'
import type { Cell } from './spreadsheet.ts'

export type DataIssue = { row: number; message: string }

/** 区分工作簿的 1900/1904 日期系统并验证日期实际存在。 */
export function dateText(cell: Cell, date1904: boolean): string {
  if (typeof cell === 'number') {
    const date = SSF.parse_date_code(cell, { date1904 })
    if (!date) throw new Error('日期数值无效')
    return dateText(
      [date.y, String(date.m).padStart(2, '0'), String(date.d).padStart(2, '0')].join('-'),
      false
    )
  }
  const match = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(String(cell ?? '').trim())
  if (!match) throw new Error('日期需为年、月、日')
  const text = match[1] + '-' + match[2].padStart(2, '0') + '-' + match[3].padStart(2, '0')
  const date = new Date(text + 'T00:00:00Z')
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== text)
    throw new Error('日期不存在')
  return text
}

/** 解析同日的 Excel 时间小数或时分秒文本，拒绝跨日和无效时刻。 */
export function timeText(cell: Cell): string {
  if (typeof cell === 'number') {
    if (cell < 0 || cell >= 1) throw new Error('时间数值需为 Excel 当日时间')
    const seconds = Math.round(cell * 86400)
    if (seconds >= 86400) throw new Error('时间超出当日')
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(/* 将数值时刻换算所得的时、分、秒都固定为两位。 */ (value) => String(value).padStart(2, '0'))
      .join(':')
  }
  const match = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(String(cell ?? '').trim())
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3] ?? 0) > 59) {
    throw new Error('时间需为有效的时:分或时:分:秒')
  }
  return [match[1], match[2], match[3] ?? '0'].map(/* 文本打卡时分秒按同一宽度输出，缺省秒数为零。 */ (value) => value.padStart(2, '0')).join(':')
}

/** 将 Excel 日期时间或同时含日期和时刻的文本转换为统一打卡时间戳。 */
function stampText(cell: Cell, date1904: boolean): string {
  if (typeof cell === 'number') {
    const date = SSF.parse_date_code(cell, { date1904 })
    if (!date) throw new Error('打卡日期时间无效')
    return (
      dateText(cell, date1904) +
      ' ' +
      [date.H, date.M, Math.floor(date.S)].map(/* Excel 日期时间中的时分秒统一补齐，供打卡标准化。 */ (value) => String(value).padStart(2, '0')).join(':')
    )
  }
  const match = /^(\S+)[ T]+(\S+)$/.exec(String(cell ?? '').trim())
  if (!match) throw new Error('打卡时间需同时包含日期和时间，或另选日期列')
  return dateText(match[1], date1904) + ' ' + timeText(match[2])
}

/** 校验各映射列互异，再按逐条打卡或逐日上下班格式读取。保留员工日期、异常和来源行，供后续核查。 */
export function normalizeAttendance(data: DataVersion, mapping: AttendanceMapping) {
  const fields =
    mapping.shape === 'daily'
      ? [mapping.employee, mapping.date, mapping.arrival, mapping.departure]
      : [mapping.employee, mapping.stamp, ...(mapping.date >= 0 ? [mapping.date] : [])]
  const inputRows = dataRows(data)
  const width = inputRows[0]?.length ?? 0
  if (
    fields.some(/* 映射列必须是有效范围内的整数，防止从相邻列误读。 */ (column) => !Number.isInteger(column) || column < 0 || column >= width) ||
    new Set(fields).size !== fields.length
  )
    throw new Error('请完整映射不同的员工、日期与时间列。')
  const rows: Cell[][] = [['员工号', '打卡时间']]
  const sourceRows: number[] = []
  const members: { employee: string; date: string; row: number }[] = []
  const issues: DataIssue[] = []
  const seen = new Set<string>()
  const warnings: DataIssue[] = []
  for (let index = 1; index < inputRows.length; index++) {
    const row = inputRows[index]
    if (row.every(/* 检查每项是否满足“cell等于null或cell等于“””的记录。 */ (cell) => cell === null || cell === '')) continue
    const sourceRow = data.sourceRows[index - 1] || index + 1
    try {
      const employee = String(row[mapping.employee] ?? '').trim()
      if (!employee) throw new Error('员工标识为空')
      if (mapping.shape === 'daily') {
        const date = dateText(row[mapping.date], data.date1904)
        members.push({ employee, date, row:index })
        for (const column of [mapping.arrival, mapping.departure]) {
          const cell = row[column]
          if (cell === null || cell === '' || cell === undefined) continue
          rows.push([employee, date + ' ' + timeText(cell)])
          sourceRows.push(sourceRow)
        }
      } else {
        const stamp =
          mapping.date >= 0
            ? dateText(row[mapping.date], data.date1904) + ' ' + timeText(row[mapping.stamp])
            : stampText(row[mapping.stamp], data.date1904)
        members.push({ employee, date: stamp.slice(0, 10), row:index })
        rows.push([employee, stamp])
        sourceRows.push(sourceRow)
      }
      const key = JSON.stringify(row)
      if (seen.has(key))
        warnings.push({ row: sourceRow, message: '存在完全重复的输入行，请核实是否需要去重' })
      seen.add(key)
    } catch (cause) {
      issues.push({ row: sourceRow, message: cause instanceof Error ? cause.message : '数据无效' })
    }
  }
  return { rows, sourceRows, members, issues, warnings }
}

/** 取出当前考勤配置所用的班次。 */
export function attendanceShift(config: AttendanceConfig): AttendanceSettings {
  const shift = {
    start: clockMinutes(config.start),
    end: clockMinutes(config.end),
    grace: Number(config.grace),
    inFrom: clockMinutes(config.inFrom),
    inTo: clockMinutes(config.inTo),
    outFrom: clockMinutes(config.outFrom),
    outTo: clockMinutes(config.outTo),
  }
  if (
    !/^\d+$/.test(config.grace) ||
    !Number.isInteger(shift.grace) ||
    shift.grace > 1439 ||
    shift.start >= shift.end ||
    shift.inFrom > shift.start ||
    shift.inTo < shift.start ||
    shift.outFrom > shift.end ||
    shift.outTo < shift.end ||
    shift.inFrom > shift.outFrom ||
    shift.inTo > shift.outTo
  ) {
    throw new Error('请核对同日班次、取卡窗口顺序和宽限分钟。')
  }
  return shift
}

/** 依据源数据和班次计算考勤结果。 */
export function calculateAttendance(data: DataVersion, state: AttendanceState) {
  const normalized = normalizeAttendance(data, state.config.mapping)
  if (normalized.issues.length) throw new Error('请先修正数据校验问题。')
  if (!normalized.members.length) throw new Error('没有可计算的考勤记录。')
  const shift = attendanceShift(state.config)
  const { month } = state.config
  const workdays = [...new Set(state.config.workdays.split(/[,，\s]+/).filter(Boolean))].sort()
  // The existing calculator validates workdays and selects records; blank daily cards
  // are added below so they remain missing cards rather than invented punches.
  let days: AttendanceDay[] = []
  if (normalized.rows.slice(1).some(/* 检查是否存在满足“String(row[1]).startsWith(month + '-')”的记录。 */ (row) => String(row[1]).startsWith(month + '-'))) {
    days = buildAttendanceDays(normalized.rows, month, workdays)
    days = days.map(/* 转换 各日期 中的每一项，组装包含punches的记录。 */ (day) => ({
      ...day,
      punches: day.punches.map(/* 转换 punches 中的每一项，组装包含来源行号的记录。 */ (punch) => ({
        ...punch,
        sourceRow: normalized.sourceRows[punch.sourceRow - 2],
      })),
    }))
  } else {
    if (
      !workdays.length ||
      workdays.some(/* 检查所有排班日期属于当前年月且日期真实存在。 */ (day) => dateText(day, false) !== day || !day.startsWith(month + '-'))
    ) {
      throw new Error('请填写所选月份内的有效工作日。')
    }
  }
  const employees = new Set(
    normalized.members.filter(/* 只保留当前月份出现过的员工记录。 */ (member) => member.date.slice(0, 7) === month).map(/* 按员工标识去重，建立月度明细中的员工清单。 */ (member) => member.employee)
  )
  if (!employees.size) throw new Error('所选月份没有员工记录。')
  const present = new Set(days.map(/* 转换 各日期 中的每一项，取出当天结果的员工。 */ (day) => day.employee))
  for (const employee of employees) {
    if (!present.has(employee)) days.push(...workdays.map(/* 转换 workdays 中的每一项，组装包含员工、日期、punches的记录。 */ (date) => ({ employee, date, punches: [] })))
  }
  const employeeOrder = new Map([...employees].map(/* 保留导入员工的显示顺序，供明细排序使用。 */ (employee, index) => [employee, index]))
  days.sort(
    /** 先按员工首次出现的顺序，再按日期排列日记录。 */
    (left, right) =>
      employeeOrder.get(left.employee)! - employeeOrder.get(right.employee)! ||
      left.date.localeCompare(right.date)
  )
  const results = days.map(/* 转换 各日期 中的每一项，按规则从候选记录中选取上下班打卡。 */ (day) =>
    selectAttendanceCards(day, shift, state.choices[day.employee + '|' + day.date])
  )
  /** 读取当前判定需要的卡点。 */
  const card = (punch?: { time: string; sourceRow: number }) =>
    punch ? punch.time + '（源表第 ' + punch.sourceRow + ' 行）' : ''
  const detailRows: Cell[][] = [
    ['员工号', '日期', '上班卡', '下班卡', '判定', '迟到分钟', '早退分钟', '冲突来源', '人工确认'],
  ]
  const monthly = new Map<string, number[]>()
  days.forEach(/* 处理 各日期 中的每一项，按考勤依据判定所属状态，追加到结果集合。 */ (day, index) => {
    const { selection, checkIn, checkOut, conflict } = results[index]
    const classification = classifyAttendance(selection, shift)
    const complete = classification.status === 'complete'
    const missingIn = classification.status === 'missing-card' && classification.missingIn
    const missingOut = classification.status === 'missing-card' && classification.missingOut
    const status =
      classification.status === 'missing-card'
        ? missingIn && missingOut
          ? '缺上下班卡'
          : missingIn
            ? '缺上班卡'
            : '缺下班卡'
        : complete
          ? '取卡完成'
          : '待确认冲突'
    const late = complete ? classification.lateMinutes : null
    const early = complete ? classification.earlyMinutes : null
    const choice = state.choices[day.employee + '|' + day.date]
    detailRows.push([
      day.employee,
      day.date,
      card(checkIn),
      card(checkOut),
      status,
      late,
      early,
      card(conflict),
      choice ? (choice === 'in' ? '指定为上班卡' : '指定为下班卡') : '',
    ])
    const previous = monthly.get(day.employee) ?? [0, 0, 0, 0, 0, 0, 0]
    const metrics = [
      1,
      Number((late ?? 0) > 0),
      late ?? 0,
      Number((early ?? 0) > 0),
      early ?? 0,
      Number(missingIn),
      Number(missingOut),
    ]
    monthly.set(
      day.employee,
      previous.map(/* 转换 previous 中的每一项，合并 值 和 metrics[column]。 */ (value, column) => value + metrics[column])
    )
  })
  const totals = [...monthly.values()].reduce(
    /** 按相同指标列累积每个员工的月度合计。 */
    (sum, row) => sum.map(/* 转换 sum 中的每一项，合并 值 和 row[index]。 */ (value, index) => value + row[index]),
    [0, 0, 0, 0, 0, 0, 0]
  )
  const summaryRows: Cell[][] = [
    ['员工号', '应出勤日', '迟到次数', '迟到分钟', '早退次数', '早退分钟', '缺上班卡次数', '缺下班卡次数'],
    ...[...monthly].map(/* 按员工输出其各项考勤指标，保留已确定的列顺序。 */ ([employee, metrics]) => [employee, ...metrics]),
    ['总计', ...totals],
  ]
  const gate = exportMonthlyAttendance(
    results.map(/* 转换 results 中的每一项，取出结果的所选范围。 */ (result) => result.selection),
    /** 计算 true。 */
    () => true
  )
  return {
    days,
    results,
    detailRows,
    summaryRows,
    blocked: gate.status === 'blocked',
    exportRows: [['考勤月份', month], ...summaryRows, [], ...detailRows] as Cell[][],
  }
}
