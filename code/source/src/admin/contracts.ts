import type { Cell } from '../domain/spreadsheet.ts'

export const modules = {
  attendance: '考勤核对',
  cleaning: '数据清洗',
  statistics: '数据统计',
  chart: '图表制作',
  general: '通用问题',
} as const
export const categories = {
  bug: '功能异常',
  difficulty: '使用困难',
  calculation: '计算疑问',
  suggestion: '改进建议',
  other: '其他',
} as const
export const statuses = {
  new: '待查看',
  triage: '待核实',
  progress: '处理中',
  waiting: '待补充',
  resolved: '已解决',
  archived: '已归档',
} as const
export const priorities = {
  normal: '普通',
  high: '重要',
  urgent: '紧急',
} as const
export const supportLimits = {
  bodyBytes: 4 * 1024 * 1024,
  reportCells: 100_000,
  reportBytes: 3 * 1024 * 1024,
  sheets: 13,
  rows: 100_001,
  columns: 256,
  tickets: 10_000,
} as const
export type Module = keyof typeof modules
export type Status = keyof typeof statuses
export type Priority = keyof typeof priorities
export type Category = keyof typeof categories
export type Report = {
  name: string
  sheets: { name: string; rows: Cell[][] }[]
}
export type FeedbackInput = {
  requestId: string
  receiptKey: string
  module: Module
  category: Category
  title: string
  description: string
  steps: string
  expected: string
  actual: string
  contact: string
  version: string
  environment: string
  consent: true
  report?: Report
}
export type Ticket = Omit<
  FeedbackInput,
  'requestId' | 'receiptKey' | 'consent' | 'report'
> & {
  id: string
  createdAt: string
  updatedAt: string
  status: Status
  priority: Priority
  owner: string
  tags: string
  reply: string
  revision: number
  hasReport: boolean
  demo: boolean
}
export type Note = { id: number | string; at: string; author: string; text: string }
export type Audit = {
  id: number | string
  at: string
  actor: string
  action: string
  ticket: string
  detail: string
}
export type TicketDetail = {
  ticket: Ticket
  notes: Note[]
  audit: Audit[]
  report?: Report
}
export type Receipt = { id: string; key: string }
export type Dashboard = {
  demo: number
  total: number
  open: number
  urgent: number
  resolved: number
  withReport: number
  recent: number
  byModule: { key: string; count: number }[]
  byCategory: { key: string; count: number }[]
  trend: { date: string; count: number }[]
  serverTime: string
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('请求格式无效。')
  return value as Record<string, unknown>
}
export function textField(
  value: unknown,
  label: string,
  max: number,
  required = false,
): string {
  if (
    typeof value !== 'string' ||
    value.length > max ||
    Array.from(value).some(
      (char) => char.charCodeAt(0) < 32 && !['\t', '\n', '\r'].includes(char),
    )
  )
    throw Error(label + '格式或长度无效。')
  const text = value.trim()
  if (required && !text) throw Error('请填写' + label + '。')
  return text
}
export function choice<T extends string>(
  value: unknown,
  options: Record<T, string>,
  label: string,
): T {
  if (typeof value !== 'string' || !Object.hasOwn(options, value))
    throw Error(label + '无效。')
  return value as T
}
export function validateReport(value: unknown): Report {
  const v = object(value)
  const name = textField(v.name, '报表名称', 160, true)
  if (
    !Array.isArray(v.sheets) ||
    !v.sheets.length ||
    v.sheets.length > supportLimits.sheets
  )
    throw Error('报表需包含1—13张工作表。')
  let cells = 0
  const names = new Set<string>()
  const sheets = v.sheets.map((input) => {
    const sheet = object(input),
      name = textField(sheet.name, '工作表名称', 31, true)
    if (/[\\/?*:[\]]/.test(name)) throw Error('工作表名称包含不能导出的字符。')
    if (names.has(name)) throw Error('工作表名称重复。')
    names.add(name)
    if (!Array.isArray(sheet.rows) || sheet.rows.length > supportLimits.rows)
      throw Error('报表行数超限。')
    let width = 0
    for (const row of sheet.rows) {
      if (!Array.isArray(row) || row.length > supportLimits.columns)
        throw Error('报表列数超限。')
      width = Math.max(width, row.length)
    }
    cells += width * sheet.rows.length
    if (cells > supportLimits.reportCells)
      throw Error(
        '反馈附件最多10万个单元格，请提供脱敏问题样例；不会截断数据。',
      )
    const rows = sheet.rows.map((row: unknown[]) => {
      return row.map((cell: unknown): Cell => {
        if (
          cell === null ||
          typeof cell === 'boolean' ||
          (typeof cell === 'number' && Number.isFinite(cell))
        )
          return cell
        if (typeof cell === 'string' && cell.length <= 32767) return cell
        throw Error('报表包含无效单元格。')
      })
    })
    return { name, rows }
  })
  const report = { name, sheets }
  if (
    new TextEncoder().encode(JSON.stringify(report)).length >
    supportLimits.reportBytes
  )
    throw Error('反馈报表内容超过3 MiB，请提供较小的脱敏样例。')
  return report
}

// A short header must not hide values in wider data rows in the read-only preview.
export function reportPreviewRows(rows: Cell[][]): Cell[][] {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0)
  if (!rows.length || rows[0].length === width) return rows
  return [
    Array.from({ length: width }, (_, index) => rows[0][index] ?? null),
    ...rows.slice(1),
  ]
}
export function validateFeedback(value: unknown): FeedbackInput {
  const v = object(value)
  if (v.consent !== true) throw Error('请确认提交范围。')
  if (
    typeof v.requestId !== 'string' ||
    !/^[\da-f-]{36}$/i.test(v.requestId) ||
    typeof v.receiptKey !== 'string' ||
    !/^[A-Za-z0-9_-]{32,100}$/.test(v.receiptKey)
  )
    throw Error('提交凭据无效。')
  return {
    requestId: v.requestId,
    receiptKey: v.receiptKey,
    consent: true,
    module: choice(v.module, modules, '模块'),
    category: choice(v.category, categories, '问题类型'),
    title: textField(v.title, '问题标题', 120, true),
    description: textField(v.description, '问题描述', 6000, true),
    steps: textField(v.steps, '复现步骤', 4000),
    expected: textField(v.expected, '预期结果', 2000),
    actual: textField(v.actual, '实际结果', 2000),
    contact: textField(v.contact, '联系方式', 160),
    version: textField(v.version, '版本', 80),
    environment: textField(v.environment, '环境', 300),
    ...(v.report === undefined ? {} : { report: validateReport(v.report) }),
  }
}
export function validateUpdate(value: unknown) {
  const v = object(value)
  if (!Number.isSafeInteger(v.revision) || Number(v.revision) < 0)
    throw Error('修订号无效。')
  return {
    revision: Number(v.revision),
    status: choice(v.status, statuses, '状态'),
    priority: choice(v.priority, priorities, '优先级'),
    owner: textField(v.owner, '负责人', 80),
    tags: textField(v.tags, '标签', 200),
    reply: textField(v.reply, '用户可见答复', 6000),
    note: textField(v.note, '内部记录', 6000),
  }
}
