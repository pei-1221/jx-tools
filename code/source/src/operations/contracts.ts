import { choice, textField } from '../admin/contracts.ts'

export const releaseVersion = 'V41-ops2'
export const operationNames = {
  visit: '进入模块',
  import: '导入并保存',
  calculate: '计算并保存',
  export: '发起下载',
  backup: '备份下载',
  restore: '恢复项目',
  history: '切换历史',
  configure: '保存配置',
  parse: '解析文件',
} as const
export const operationModules = {
  attendance: '考勤核对',
  cleaning: '数据清洗',
  statistics: '数据统计',
  chart: '图表制作',
  general: '公共流程',
} as const
export type UsageEvent = {
  id: string
  module: keyof typeof operationModules
  operation: keyof typeof operationNames
  result: 'success' | 'failure' | 'cancelled'
  durationMs: number
  version: string
}
export function validateEvents(value: unknown): UsageEvent[] {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('统计请求无效。')
  const v = value as Record<string, unknown>
  if (
    Object.keys(v).some((k) => !['consent', 'events'].includes(k)) ||
    v.consent !== true ||
    !Array.isArray(v.events) ||
    !v.events.length ||
    v.events.length > 20
  )
    throw Error('统计必须经明确同意，每批最多20条。')
  return v.events.map((raw: unknown) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
      throw Error('统计事件无效。')
    const e = raw as Record<string, unknown>
    if (
      Object.keys(e).sort().join(',') !==
      'durationMs,id,module,operation,result,version'
    )
      throw Error('统计包含未允许的字段。')
    if (
      typeof e.id !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(e.id)
    )
      throw Error('事件编号无效。')
    if (
      !Number.isSafeInteger(e.durationMs) ||
      Number(e.durationMs) < 0 ||
      Number(e.durationMs) > 86400000
    )
      throw Error('耗时无效。')
    if (e.version !== releaseVersion) throw Error('统计版本不支持。')
    return {
      id: e.id,
      module: choice(e.module, operationModules, '模块'),
      operation: choice(e.operation, operationNames, '操作'),
      result: choice(
        e.result,
        { success: '', failure: '', cancelled: '' },
        '结果',
      ),
      durationMs: Number(e.durationMs),
      version: e.version,
    }
  })
}
export type Settings = {
  revision: number
  notice: string
  feedbackEnabled: boolean
  telemetryEnabled: boolean
  updatedAt: string
}
export function validateSettings(value: unknown): Omit<Settings, 'updatedAt'> {
  if (!value || typeof value !== 'object') throw Error('设置无效。')
  const v = value as Record<string, unknown>
  if (
    !Number.isSafeInteger(v.revision) ||
    Number(v.revision) < 0 ||
    typeof v.feedbackEnabled !== 'boolean' ||
    typeof v.telemetryEnabled !== 'boolean'
  )
    throw Error('设置版本或开关无效。')
  return {
    revision: Number(v.revision),
    notice: textField(v.notice, '公告', 500),
    feedbackEnabled: v.feedbackEnabled,
    telemetryEnabled: v.telemetryEnabled,
  }
}
export type UsageRow = {
  module: string
  operation: string
  version: string
  success: number
  failure: number
  cancelled: number
  durationMs: number
  maxMs: number
}
export type UsageReport = {
  total: number
  days: number
  rows: UsageRow[]
  trend: { date: string; count: number }[]
  serverTime: string
}
export type Incident = {
  id: string
  module: string
  operation: string
  version: string
  count: number
  firstAt: string
  lastAt: string
  status: 'open' | 'investigating' | 'resolved'
  note: string
  revision: number
}
