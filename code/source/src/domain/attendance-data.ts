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

export function timeText(cell: Cell): string {
  if (typeof cell === 'number') {
    if (cell < 0 || cell >= 1) throw new Error('时间数值需为 Excel 当日时间')
    const seconds = Math.round(cell * 86400)
    if (seconds >= 86400) throw new Error('时间超出当日')
    return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map((value) => String(value).padStart(2, '0'))
      .join(':')
  }
  const match = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?$/.exec(String(cell ?? '').trim())
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3] ?? 0) > 59) {
    throw new Error('时间需为有效的时:分或时:分:秒')
  }
  return [match[1], match[2], match[3] ?? '0'].map((value) => value.padStart(2, '0')).join(':')
}

function stampText(cell: Cell, date1904: boolean): string {
  if (typeof cell === 'number') {
    const date = SSF.parse_date_code(cell, { date1904 })
    if (!date) throw new Error('打卡日期时间无效')
    return (
      dateText(cell, date1904) +
      ' ' +
      [date.H, date.M, Math.floor(date.S)].map((value) => String(value).padStart(2, '0')).join(':')
    )
  }
  const match = /^(\S+)[ T]+(\S+)$/.exec(String(cell ?? '').trim())
  if (!match) throw new Error('打卡时间需同时包含日期和时间，或另选日期列')
  return dateText(match[1], date1904) + ' ' + timeText(match[2])
}

export function normalizeAttendance(data: DataVersion, mapping: AttendanceMapping) {
  const fields =
    mapping.shape === 'daily'
      ? [mapping.employee, mapping.date, mapping.arrival, mapping.departure]
      : [mapping.employee, mapping.stamp, ...(mapping.date >= 0 ? [mapping.date] : [])]
  const inputRows = dataRows(data)
  const width = inputRows[0]?.length ?? 0
  if (
    fields.some((column) => !Number.isInteger(column) || column < 0 || column >= width) ||
    new Set(fields).size !== fields.length
  )
    throw new Error('请完整映射不同的员工、日期与时间列。')
  const rows: Cell[][] = [['员工号', '打卡时间']]
  const sourceRows: number[] = []
  const members: { employee: string; date: string }[] = []
  const issues: DataIssue[] = []
  const seen = new Set<string>()
  const warnings: DataIssue[] = []
  for (let index = 1; index < inputRows.length; index++) {
    const row = inputRows[index]
    if (row.every((cell) => cell === null || cell === '')) continue
    const sourceRow = data.sourceRows[index - 1] || index + 1
    try {
      const employee = String(row[mapping.employee] ?? '').trim()
      if (!employee) throw new Error('员工标识为空')
      if (mapping.shape === 'daily') {
        const date = dateText(row[mapping.date], data.date1904)
        members.push({ employee, date })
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
        members.push({ employee, date: stamp.slice(0, 10) })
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
  if (normalized.rows.slice(1).some((row) => String(row[1]).startsWith(month + '-'))) {
    days = buildAttendanceDays(normalized.rows, month, workdays)
    days = days.map((day) => ({
      ...day,
      punches: day.punches.map((punch) => ({
        ...punch,
        sourceRow: normalized.sourceRows[punch.sourceRow - 2],
      })),
    }))
  } else {
    if (
      !workdays.length ||
      workdays.some((day) => dateText(day, false) !== day || !day.startsWith(month + '-'))
    ) {
      throw new Error('请填写所选月份内的有效工作日。')
    }
  }
  const employees = new Set(
    normalized.members.filter((member) => member.date.slice(0, 7) === month).map((member) => member.employee)
  )
  if (!employees.size) throw new Error('所选月份没有员工记录。')
  const present = new Set(days.map((day) => day.employee))
  for (const employee of employees) {
    if (!present.has(employee)) days.push(...workdays.map((date) => ({ employee, date, punches: [] })))
  }
  const employeeOrder = new Map([...employees].map((employee, index) => [employee, index]))
  days.sort(
    (left, right) =>
      employeeOrder.get(left.employee)! - employeeOrder.get(right.employee)! ||
      left.date.localeCompare(right.date)
  )
  const results = days.map((day) =>
    selectAttendanceCards(day, shift, state.choices[day.employee + '|' + day.date])
  )
  const card = (punch?: { time: string; sourceRow: number }) =>
    punch ? punch.time + '（源表第 ' + punch.sourceRow + ' 行）' : ''
  const detailRows: Cell[][] = [
    ['员工号', '日期', '上班卡', '下班卡', '判定', '迟到分钟', '早退分钟', '冲突来源', '人工确认'],
  ]
  const monthly = new Map<string, number[]>()
  days.forEach((day, index) => {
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
      previous.map((value, column) => value + metrics[column])
    )
  })
  const totals = [...monthly.values()].reduce(
    (sum, row) => sum.map((value, index) => value + row[index]),
    [0, 0, 0, 0, 0, 0, 0]
  )
  const summaryRows: Cell[][] = [
    ['员工号', '应出勤日', '迟到次数', '迟到分钟', '早退次数', '早退分钟', '缺上班卡次数', '缺下班卡次数'],
    ...[...monthly].map(([employee, metrics]) => [employee, ...metrics]),
    ['总计', ...totals],
  ]
  const gate = exportMonthlyAttendance(
    results.map((result) => result.selection),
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
