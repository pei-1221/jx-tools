type AttendanceSelection =
  | { status: 'unconfirmed-conflict' }
  | { status: 'resolved'; checkIn: number | null; checkOut: number | null }

type Shift = { start: number; end: number; grace: number }

/** 按考勤依据判定所属状态。 */
export function classifyAttendance(selection: AttendanceSelection, shift: Shift) {
  if (selection.status === 'unconfirmed-conflict') {
    return { status: 'unconfirmed-conflict' } as const
  }

  const { checkIn, checkOut } = selection
  if (checkIn === null || checkOut === null) {
    return { status: 'missing-card', missingIn: checkIn === null, missingOut: checkOut === null } as const
  }

  return {
    status: 'complete',
    lateMinutes: Math.max(0, checkIn - shift.start - shift.grace),
    earlyMinutes: Math.max(0, shift.end - checkOut - shift.grace),
  } as const
}

/** 把月考勤结果整理为导出数据。 */
export function exportMonthlyAttendance<T>(
  selections: readonly AttendanceSelection[],
  write: (selections: readonly AttendanceSelection[]) => T,
): { status: 'blocked'; reason: string } | { status: 'exported'; value: T } {
  if (selections.some(/* 检查是否存在满足“状态等于“unconfirmed-conflict””的记录。 */ ({ status }) => status === 'unconfirmed-conflict')) {
    return { status: 'blocked', reason: '请先确认所有取卡冲突，再导出正式月报。' }
  }

  return { status: 'exported', value: write(selections) }
}

export type Punch = { time: string; seconds: number; sourceRow: number }
export type AttendanceDay = { employee: string; date: string; punches: Punch[] }
export type CardSide = 'in' | 'out'
export type AttendanceSettings = Shift & {
  inFrom: number; inTo: number; outFrom: number; outTo: number
}

/** 将时钟时间换算为分钟。 */
export function clockMinutes(value: string) {
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error('时间须为有效的 HH:mm。')
  const [hour, minute] = value.split(':').map(Number)
  return hour * 60 + minute
}

/** 检查日期输入能否用于考勤判定。 */
function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

/** 按员工和日期组装考勤日记录。 */
export function buildAttendanceDays(
  rows: (string | number | boolean | null)[][], month: string, workdays: string[],
): AttendanceDay[] {
  if (!workdays.length || workdays.some(/* 排班日期必须存在并属于所选月份，避免把其他月份计入月报。 */ date => !validDate(date) || date.slice(0, 7) !== month)) {
    throw new Error('请填写所选月份内的有效工作日。')
  }
  const employeeColumn = rows[0]?.indexOf('员工号') ?? -1
  const timeColumn = rows[0]?.indexOf('打卡时间') ?? -1
  if (employeeColumn < 0 || timeColumn < 0) throw new Error('需要员工号和打卡时间两列。')

  const employees = new Map<string, Map<string, Punch[]>>()
  for (const [index, row] of rows.slice(1).entries()) {
    if (row.every(/* 检查每项是否满足“值等于null或值等于“””的记录。 */ value => value === null || value === '')) continue
    const employee = String(row[employeeColumn] ?? '').trim()
    const stamp = String(row[timeColumn] ?? '').trim()
    const match = /^(\d{4}-\d{2}-\d{2})[ T]((?:[01]\d|2[0-3]):[0-5]\d)(?::([0-5]\d))?$/.exec(stamp)
    if (!employee || !match || !validDate(match[1])) throw new Error(`第 ${index + 2} 行员工号或文本打卡时间无效。`)
    const [, date, time, second = '00'] = match
    if (date.slice(0, 7) !== month) continue
    const days = employees.get(employee) ?? new Map<string, Punch[]>()
    employees.set(employee, days)
    const punches = days.get(date) ?? []
    const seconds = clockMinutes(time) * 60 + Number(second)
    if (!punches.some(/* 检查是否存在满足“seconds等于seconds”的记录。 */ punch => punch.seconds === seconds)) {
      punches.push({ time: `${time}:${second}`, seconds, sourceRow: index + 2 })
    }
    days.set(date, punches)
  }
  if (!employees.size) throw new Error('所选月份没有员工打卡记录。')
  return [...employees].flatMap(/* 展开 [...employees] 中的每一项，转换各项数据。 */ ([employee, days]) => [...new Set(workdays)].sort().map(/* 为每个工作日生成员工记录，无卡日期也保留以识别缺卡。 */ date => ({
    employee, date, punches: (days.get(date) ?? []).sort(/* 比较两项以确定顺序，计算 seconds 与 seconds 的差。 */ (a, b) => a.seconds - b.seconds),
  })))
}

/** 按规则从候选记录中选取上下班打卡。 */
export function selectAttendanceCards(day: AttendanceDay, shift: AttendanceSettings, choice?: CardSide) {
  /** 判断候选卡点是否处于有效范围。 */
  const eligible = (from: number, to: number) => day.punches.filter(/* 只从含边界的有效取卡窗口中筛出候选打卡。 */ punch => {
    const minute = Math.floor(punch.seconds / 60)
    return minute >= from && minute <= to
  })
  const arrivals = eligible(shift.inFrom, shift.inTo)
  const departures = eligible(shift.outFrom, shift.outTo)
  let checkIn: Punch | undefined = arrivals[0]
  let checkOut: Punch | undefined = departures.at(-1)
  const conflict = checkIn && checkIn === checkOut ? checkIn : undefined
  if (conflict && !choice) return { selection: { status: 'unconfirmed-conflict' } as const, conflict }
  if (conflict && choice === 'in') checkOut = departures.at(-2)
  if (conflict && choice === 'out') checkIn = arrivals[1]
  // An alternative in the overlapping window may still be earlier than the chosen arrival or later than the chosen departure.
  if (conflict && checkIn && checkOut && checkIn.seconds >= checkOut.seconds) {
    if (choice === 'in') checkOut = undefined
    else checkIn = undefined
  }
  const selection: AttendanceSelection = {
    status: 'resolved',
    checkIn: checkIn ? Math.floor(checkIn.seconds / 60) : null,
    checkOut: checkOut ? Math.floor(checkOut.seconds / 60) : null,
  }
  return { selection, checkIn, checkOut, conflict }
}
