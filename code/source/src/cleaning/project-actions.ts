import { dataRows, resultVersion, versionById } from '../domain/project.ts'
import type { Project } from '../domain/project.ts'
import type { CleaningStep } from './types.ts'
import { runCleaning } from './engine.ts'
import { validateCleaningSteps } from './validation.ts'

/** Pure snapshot updates; the caller owns the existing atomic local transaction. */
/** 将清洗计划保存到项目。 */
export function saveCleaningPlan(
  current: Project,
  inputId: string,
  steps: CleaningStep[]
): Project {
  if (current.modules.cleaning.inputId !== inputId) throw new Error('清洗输入已变更，请重新预览。')
  const input = versionById(current, inputId)
  validateCleaningSteps(steps, input.rows[0]?.length ?? 0, dataRows(input).length - 1)
  return {
    ...current,
    lastTool: 'cleaning',
    modules: {
      ...current.modules,
      cleaning: {
        ...current.modules.cleaning,
        pipeline: steps,
        resultId: undefined,
        redoId: undefined,
        draft: undefined,
      },
    },
  }
}
/** 按计划产生并登记清洗结果版本。 */
export function executeCleaningPlan(
  current: Project,
  inputId: string,
  steps: CleaningStep[],
  replayBaseline?: CleaningStep[]
): Project {
  const state = current.modules.cleaning
  if (state.inputId !== inputId || JSON.stringify(state.pipeline) !== JSON.stringify(steps))
    throw new Error('清洗输入或步骤已变化，请重新预览。')
  const input = versionById(current, inputId),
    computed = runCleaning(input, steps, !!state.replayVersionId)
  let replayPrefixLength = 0
  while (state.replayVersionId && replayBaseline && replayPrefixLength < steps.length &&
      JSON.stringify(steps[replayPrefixLength]) === JSON.stringify(replayBaseline[replayPrefixLength]))
    replayPrefixLength++
  const result = {
    ...resultVersion(
      input,
      'cleaning',
      computed.rows,
      'cleaning',
      {
        pipeline: steps,
        ...(state.replayVersionId && { replayVersionId: state.replayVersionId, replayPrefixLength }),
      },
      '用户核对步骤与异常后执行清洗'
    ),
    sourceRows: computed.sourceRows,
  }
  return {
    ...current,
    lastTool: 'cleaning',
    versions: [...current.versions, result],
    modules: {
      ...current.modules,
      cleaning: { ...state, resultId: result.id, redoId: undefined, draft: undefined, replayVersionId: undefined },
    },
  }
}
/** 把选定结果恢复为项目当前使用的清洗版本。 */
export function restoreCleaningResult(
  current: Project,
  inputId: string,
  action: 'undo' | 'redo'
): Project {
  const state = current.modules.cleaning
  if (state.inputId !== inputId) throw new Error('清洗输入已变更。')
  if (action === 'undo' ? !state.resultId : !state.redoId)
    throw new Error('没有可以撤销或重做的结果。')
  return {
    ...current,
    modules: {
      ...current.modules,
      cleaning: {
        ...state,
        resultId: action === 'undo' ? undefined : state.redoId,
        redoId: action === 'undo' ? state.resultId : undefined,
      },
    },
  }
}
