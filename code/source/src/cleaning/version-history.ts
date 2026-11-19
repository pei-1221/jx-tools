import type { DataVersion } from '../domain/project.ts'
import { cleaningOperations } from './types.ts'
import type { CleaningStep } from './types.ts'

type CleaningHistoryEntry = {
  data: DataVersion
  number: number
  label: string
  steps: CleaningStep[]
  stepVersions: number[]
  savedSteps: CleaningStep[]
  replayed: boolean
}

/** 按历史版本重建各步骤的结果关系。 */
export function replayStepVersions(targetId: string, entries: ReadonlyMap<string, CleaningHistoryEntry>) {
  const batches: number[][] = []
  let entry = entries.get(targetId)
  while (entry?.data.kind === 'cleaning') {
    batches.push(entry.steps.length ? entry.stepVersions : [entry.number])
    entry = entry.data.parentId ? entries.get(entry.data.parentId) : undefined
  }
  return batches.reverse().flat()
}

/** 按项目来源整理清洗版本历史。 */
export function cleaningVersionHistory(versions: Array<{ data: DataVersion; number: number }>) {
  const lastByInput = new Map<string, { signatures: string[]; stepVersions: number[] }>()
  const entries = new Map<string, CleaningHistoryEntry>()
  return versions.map(/* 为每个保存的数据版本生成历史标签和流程说明。 */ ({ data, number }) => {
    const config = (data.kind === 'cleaning' ? data.operation?.config : undefined) as {
      pipeline?: unknown
      replayVersionId?: unknown
      replayPrefixLength?: unknown
    } | undefined
    const pipeline = config?.pipeline
    const steps: CleaningStep[] = Array.isArray(pipeline) && pipeline.every(/* 检查历史步骤是否保留有效标识、操作类型和配置。 */ (step) =>
      step && typeof step.id === 'string' && cleaningOperations.includes(step.operation) && Array.isArray(step.columns)
    ) ? pipeline : []
    const signatures = steps.map(/* 转换 steps 中的每一项，序列化数据。 */ (step) => JSON.stringify(step))
    const previous = data.parentId ? lastByInput.get(data.parentId) : undefined
    const replayed = typeof config?.replayVersionId === 'string' && entries.has(config.replayVersionId)
    const replayVersions = replayed ? replayStepVersions(config.replayVersionId as string, entries) : []
    let shared = 0
    if (replayed) {
      const count = config?.replayPrefixLength
      if (typeof count === 'number' && Number.isInteger(count) && count >= 0)
        shared = Math.min(count, steps.length, replayVersions.length)
    } else {
      while (shared < signatures.length && signatures[shared] === previous?.signatures[shared]) shared++
    }
    if (shared === signatures.length) shared = 0
    const priorVersions = replayed ? replayVersions : previous?.stepVersions
    const stepVersions = signatures.map(/* 转换 signatures 中的每一项，按索引小于shared选择对应结果。 */ (_, index) => index < shared ? priorVersions![index] : number)
    if (data.parentId && steps.length) lastByInput.set(data.parentId, { signatures, stepVersions })

    const savedSteps = steps.slice(shared)
    const manual = data.kind === 'cleaning' && data.label.startsWith('人工修正结果')
    const label = data.kind === 'source' ? '原始数据'
      : savedSteps.length ? '已执行 ' + savedSteps.length + ' 个步骤'
      : manual ? '人工修正结果'
      : data.label
    const entry = { data, number, label, steps, stepVersions, savedSteps, replayed }
    entries.set(data.id, entry)
    return entry
  })
}

export type CleaningVersionHistory = ReturnType<typeof cleaningVersionHistory>
