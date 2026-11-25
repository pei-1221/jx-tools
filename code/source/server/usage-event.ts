export const modules = ['attendance', 'cleaning', 'statistics', 'chart'] as const
export type Usage = { id: string; module: string; device: string; flow: string; operation: string; stage: string; outcome: string; version: string; source: string; duration: number; code: string; at: string }
export const stages = ['visit', 'import', 'rules', 'review', 'export']
/** 按允许字段和取值校验匿名使用事件，并由服务端补记接收时间。 */
export function usage(raw: Record<string, unknown>): Usage {
  const keys = ['id', 'module', 'device', 'flow', 'operation', 'stage', 'outcome', 'version', 'source', 'duration', 'code']
  if (Object.keys(raw).some(/* 查找匿名统计约定以外的字段。 */ k => !keys.includes(k))) throw new Error('不允许的统计字段')
  for (const key of ['id', 'device', 'flow', 'operation']) if (typeof raw[key] !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(raw[key] as string)) throw new Error('标识无效')
  if (!modules.includes(raw.module as typeof modules[number]) || !stages.includes(String(raw.stage)) || !['start','success','failure','cancel'].includes(String(raw.outcome))) throw new Error('事件无效')
  if (typeof raw.version !== 'string' || !/^[\d.]{1,20}$/.test(raw.version) || !['web','direct'].includes(String(raw.source)) || typeof raw.duration !== 'number' || !Number.isFinite(raw.duration) || raw.duration < 0 || raw.duration > 86400000 || !['', 'IMPORT_FAILED', 'RULES_FAILED', 'REVIEW_FAILED', 'EXPORT_FAILED'].includes(String(raw.code))) throw new Error('事件字段无效')
  return { ...raw, at: new Date().toISOString() } as Usage
}
