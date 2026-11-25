import { cleaningOperations } from './types.ts'
import type { CleaningCorrection, CleaningStep } from './types.ts'
/** 检查清洗步骤与当前列范围及参数是否相容。 */
export function validateCleaningSteps(
  value: unknown,
  width: number,
  rowCount = Infinity
): asserts value is CleaningStep[] {
  if (!Array.isArray(value) || value.length > 40) throw new Error('清洗步骤无效，最多40步。')
  const ids = new Set<string>()
  for (const step of value) {
    if (
      !step ||
      typeof step !== 'object' ||
      typeof step.id !== 'string' ||
      !step.id ||
      ids.has(step.id) ||
      !cleaningOperations.includes(step.operation) ||
      !Array.isArray(step.columns) ||
      !step.columns.length ||
      new Set(step.columns).size !== step.columns.length ||
      !step.columns.every(
        /** 限制处理列为当前工作表范围内的非负整数。 */
        (c: unknown) => Number.isInteger(c) && Number(c) >= 0 && Number(c) < width
      )
    )
      throw new Error('清洗步骤或处理列无效。')
    ids.add(step.id)
    if (step.operation === 'manualCorrection' && !step.corrections?.length)
      throw new Error('请保留至少一处人工修正，或移除此步骤。')
    if (
      step.checkOnly !== undefined &&
      (typeof step.checkOnly !== 'boolean' ||
        (step.checkOnly &&
          !['date', 'amount', 'phone', 'certificate', 'email'].includes(step.operation)))
    )
      throw new Error('清洗检查规则无效。')
    if (step.corrections !== undefined) {
      if (
        !Array.isArray(step.corrections) ||
        ['deduplicate', 'markDuplicates', 'removeEmptyRows'].includes(step.operation)
      )
        throw new Error('人工修改记录无效。')
      const locations = new Set<string>()
      for (const correction of step.corrections as CleaningCorrection[]) {
        if (
          !correction ||
          !Number.isSafeInteger(correction.inputRow) ||
          correction.inputRow < 1 ||
          correction.inputRow > rowCount ||
          !step.columns.includes(correction.column) ||
          typeof correction.value !== 'string' ||
          (step.operation !== 'manualCorrection' && !correction.value.trim()) ||
          typeof correction.reason !== 'string' ||
          !correction.reason ||
          !(
            correction.original === null ||
            typeof correction.original === 'string' ||
            typeof correction.original === 'boolean' ||
            (typeof correction.original === 'number' && Number.isFinite(correction.original))
          )
        )
          throw new Error('人工修改的位置或内容无效。')
        const key = correction.inputRow + ':' + correction.column
        if (locations.has(key)) throw new Error('同一步骤含重复的人工修改。')
        locations.add(key)
      }
    }
    const choices: [string, readonly unknown[]][] = [
      ['dateOrder', ['reject', 'mdy', 'dmy']],
      ['dateInput', ['auto', 'excel']],
      ['dateTime', ['reject', 'preserve']],
      ['twoDigitYearBase', [1900, 2000]],
      ['phoneRegion', ['cn', 'generic']],
      ['phoneOutput', ['local', 'international']],
      ['certificateMode', ['cn', 'generic']],
    ]
    for (const [name, allowed] of choices)
      if (step[name] !== undefined && !allowed.includes(step[name]))
        throw new Error('日期或身份整理设置无效。')
    if (
      step.operation === 'replace' &&
      (typeof step.value !== 'string' || !step.value || typeof step.replacement !== 'string')
    )
      throw new Error('请填写查找内容和替换内容。')
    if (step.operation === 'amount' && !['元', '¥', '￥', 'auto'].includes(step.value))
      throw new Error('请选择支持的金额单位。')
    if (
      step.operation === 'round' &&
      (!Number.isInteger(step.digits) || step.digits < 0 || step.digits > 6)
    )
      throw new Error('小数位数应为0至6。')
    if (
      step.operation === 'date' &&
      !['YYYY-MM-DD', 'YYYY/MM/DD', 'YYYY年MM月DD日'].includes(step.format)
    )
      throw new Error('日期格式无效。')
    if (step.operation === 'time' && !['HH:mm:ss', 'HH:mm'].includes(step.format))
      throw new Error('时间格式无效。')
    if (step.keep !== undefined && !['first', 'last'].includes(step.keep))
      throw new Error('重复记录保留方式无效。')
  }
}
