import type { CleaningOperation, CleaningStep } from './types'
export const groups = [
  '快速整理',
  '文本整理',
  '数字整理',
  '日期与时间',
  '行列整理',
  '合并与匹配',
] as const
export const operations: { id: CleaningOperation; label: string; group: number; hint: string }[] = [
  { id: 'trim', label: '整理首尾空格', group: 0, hint: '「 销售部 」→「销售部」' },
  { id: 'invisible', label: '清除不可见字符', group: 0, hint: '保留换行与制表符' },
  { id: 'deduplicate', label: '去除重复记录', group: 0, hint: '按所选列比较，预览后删除' },
  { id: 'markDuplicates', label: '标记重复记录', group: 0, hint: '新增标记列，保留记录' },
  { id: 'collapseSpaces', label: '合并连续空格', group: 1, hint: '多个空格 → 一个空格' },
  { id: 'removeSpaces', label: '删除文本空格', group: 1, hint: '仅删除空格，不删除换行' },
  { id: 'upper', label: '转为大写', group: 1, hint: 'abc → ABC' },
  { id: 'lower', label: '转为小写', group: 1, hint: 'ABC → abc' },
  { id: 'halfWidth', label: '转为半角', group: 1, hint: 'ＡＢ１２ → AB12' },
  { id: 'fullWidth', label: '转为全角', group: 1, hint: 'AB12 → ＡＢ１２' },
  { id: 'replace', label: '查找与替换', group: 1, hint: '按字面内容替换，不使用正则' },
  { id: 'phone', label: '手机号整理', group: 1, hint: '+86 138-0000-0000 → 13800000000' },
  {
    id: 'certificate',
    label: '证件号整理',
    group: 1,
    hint: '保留文本；核对18位身份证格式和校验位',
  },
  { id: 'email', label: '邮箱整理', group: 1, hint: '去首尾空格，域名小写，用户名大小写保留' },
  { id: 'number', label: '文本转数字', group: 2, hint: '1,000 → 1000；编码保留' },
  { id: 'amount', label: '去除金额单位', group: 2, hint: '1,000元 → 1000' },
  { id: 'percent', label: '百分比转数值', group: 2, hint: '25% → 0.25' },
  { id: 'round', label: '数值四舍五入', group: 2, hint: '改变实际数值，不设置Excel显示样式' },
  { id: 'date', label: '统一日期', group: 3, hint: '2026/11/1 → 2026-11-01' },
  { id: 'time', label: '统一时间', group: 3, hint: '9:05 → 09:05:00' },
  { id: 'required', label: '检查必填', group: 4, hint: '标记已选列中的空值' },
  { id: 'removeEmptyRows', label: '删除完全空白行', group: 4, hint: '仅删除整行为空的记录' },
]
/** 把内部操作类型转为界面名称。 */
export function operationLabel(operation: CleaningOperation) {
  if (operation === 'manualCorrection') return '人工修正'
  return operations.find(/* 查找首个满足“标识等于操作标识”的记录。 */ (item) => item.id === operation)!.label
}
/** 为当前配置生成可读的步骤说明。 */
export function stepLabel(step: CleaningStep) {
  return operationLabel(step.operation) + (step.checkOnly ? '（仅检查）' : '')
}
/** 按操作类型建立初始清洗步骤。 */
export function newStep(operation: CleaningOperation, columns: number[]): CleaningStep {
  return {
    id: crypto.randomUUID(),
    operation,
    columns,
    ...(operation === 'amount' ? { value: '元' } : {}),
    ...(operation === 'date'
      ? {
          format: 'YYYY-MM-DD',
          dateOrder: 'reject' as const,
          dateInput: 'auto' as const,
          dateTime: 'preserve' as const,
        }
      : {}),
    ...(operation === 'phone' ? { phoneRegion: 'cn' as const, phoneOutput: 'local' as const } : {}),
    ...(operation === 'certificate' ? { certificateMode: 'cn' as const } : {}),
    ...(operation === 'time' ? { format: 'HH:mm:ss' } : {}),
    ...(operation === 'replace' ? { value: '', replacement: '' } : {}),
    ...(operation === 'round' ? { digits: 2 } : {}),
    ...(operation === 'deduplicate' ? { keep: 'first' as const } : {}),
  }
}
