export const statusLabels = [
  '正常',
  '休息',
  '请假',
  '年假',
  '调休',
  '病假',
  '事假',
  '其他假',
  '外出',
  '旷工',
  '迟到',
  '早退',
  '缺卡',
  '待核对',
  '加班',
] as const
export type DayStatus = (typeof statusLabels)[number]
export const defaultSymbols: Record<DayStatus, string> = {
  正常: '✓',
  休息: '休',
  请假: '假',
  年假: '年',
  调休: '调',
  病假: '病',
  事假: '事',
  其他假: '其他假',
  外出: '外',
  旷工: '旷',
  迟到: '迟',
  早退: '早',
  缺卡: '缺',
  待核对: '待',
  加班: '加',
}
export const leaveTypes = [
  '请假',
  '年假',
  '调休',
  '病假',
  '事假',
  '其他假',
] as const
export type LeaveType = (typeof leaveTypes)[number]
// Keep the historical value 外出 in saved projects; its public label is 因公外出.
export const absenceTypes = [...leaveTypes, '外出', '旷工'] as const
/** 将考勤内部状态映射为展示名称。 */
export function attendanceLabel(value: string): string {
  return value === '外出' ? '因公外出' : value === '休息日确认' ? '确认休息' : value
}
export type SupplementType =
  (typeof absenceTypes)[number] | '补卡' | '加班' | '休息日确认' | '确认出勤'
export type Employee = { id: string; name: string; department: string }
export type SourcePunch = {
  id: string
  employee: string
  date: string
  seconds: number
  cell: string
  raw: string
  manual?: boolean
}
export type ImportIssue = {
  cell: string
  message: string
  employee?: string
  raw: string
}
export type AttendanceSource = {
  layout: 'blocks' | 'mapped'
  employees: Employee[]
  punches: SourcePunch[]
  issues: ImportIssue[]
  occupiedCells: number
}
export type ShiftPoint = { scheduled: string; from: string; to: string }
export type Rules = {
  transferRest?: [number,number][]
  transferParts?: import("./shift-transfer.ts").TransferPart[]
  mode: 'four' | 'two'
  lunch?: { enabled: boolean; start: string; end: string }
  points: [ShiftPoint, ShiftPoint, ShiftPoint, ShiftPoint]
  noonFrom: string
  noonTo: string
  gapMinutes: number
  graceMinutes: number
  lateMode: 'scheduled' | 'excess'
  earlyMode: 'scheduled' | 'excess'
  restWeekdays: number[]
  workDates: string[]
  restDates: string[]
}
export type Supplement = {
  id: string
  employee: string
  date: string
  type: SupplementType
  start: string
  end: string
  reason: string
  confirmSchedule?: true
}
export type JournalEntry = {
  at: string
  action: '新增' | '修改' | '删除'
  before?: Supplement
  after?: Supplement
}
export type PunchOverride = {
  employee: string
  date: string
  node: number
  mode: Rules['mode']
  punch: SourcePunch
  reason: string
}
export type PunchAudit = {
  at: string
  employee: string
  date: string
  node: number
  mode: Rules['mode']
  reason: string
  before: SourcePunch | null
  after: SourcePunch | null
  action: '选卡' | '恢复自动'
}
export type AttendanceWorkspace = {
  roster?: { name: string; plan: import('./roster.ts').Roster }
  version: 1
  rules: Rules
  supplements: Supplement[]
  journal: JournalEntry[]
  punchOverrides?: PunchOverride[]
  punchAudit?: PunchAudit[]
  symbols: Record<DayStatus, string>
}
export type SessionResult = {
  label: '上午' | '下午' | '全天'
  scheduled: [number, number]
  selected: [SourcePunch | null, SourcePunch | null]
  statuses: DayStatus[]
  partialStatuses: DayStatus[]
  issues: string[]
  pending: boolean
  expectedSeconds: number
  workedSeconds: number
  businessSeconds: number
  leaveSeconds: number
  recognizedSeconds: number
  lateSeconds: number
  earlySeconds: number
}
export type DayResult = {
  transferCounts?: number[]
  dayRules?: Rules
  sessions: SessionResult[]
  workingIntervals: [number, number][]
  employee: string
  date: string
  rest: boolean
  punches: SourcePunch[]
  selected: (SourcePunch | null)[]
  unused: { punch: SourcePunch; reason: string }[]
  statuses: DayStatus[]
  issues: string[]
  notes: Supplement[]
  expectedSeconds: number
  workedSeconds: number
  absenceSeconds: number
  leaveSeconds: number
  businessSeconds: number
  recognizedSeconds: number
  leaveByTypeSeconds: Record<LeaveType, number>
  overtimeSeconds: number
  lateSeconds: number
  earlySeconds: number
  confirmedSegments: number
  pending: boolean
}
/** 创建与当前源表类型匹配的初始工作区。 */
export function defaultWorkspace(blocks = true): AttendanceWorkspace {
  return {
    version: 1,
    rules: {
      mode: blocks ? 'four' : 'two',
      points: [
        { scheduled: '09:00', from: '06:00', to: '11:00' },
        { scheduled: '12:00', from: '12:00', to: '14:30' },
        { scheduled: '14:00', from: '12:00', to: '14:30' },
        { scheduled: '18:00', from: '16:00', to: '23:00' },
      ],
      noonFrom: '12:00',
      noonTo: '14:30',
      gapMinutes: 10,
      graceMinutes: 0,
      lateMode: 'scheduled',
      earlyMode: 'scheduled',
      restWeekdays: [0, 6],
      workDates: [],
      restDates: [],
    },
    supplements: [],
    journal: [],
    symbols: { ...defaultSymbols },
  }
}
