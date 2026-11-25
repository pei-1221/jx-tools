import type { Grid, Query } from './table-query.ts'
import { DecimalSum } from './decimal-sum.ts'

/** 从当前正在预览的步骤追踪自动合计列，包括重命名和保留列。 */
export function groupedSumColumn(steps: Query[]) {
  let name: string | undefined
  for (const step of steps) {
    if (step.action === 'group') name = step.mode === 'sum' ? step.target.trim() : undefined
    else if (name && step.action === 'rename' && step.columns[0] === name) name = step.target.trim()
    else if (name && step.action === 'keepColumns' && !step.columns.includes(name)) name = undefined
    else if (name && step.action === 'split' && step.columns[0] === name && step.keepOriginal === false) name = undefined
  }
  return name
}

const amountFormat = new Intl.NumberFormat('zh-CN', {minimumFractionDigits:2, maximumFractionDigits:20})

/** 金额至少显示到分，保留有意义的小数；极小值避免显示为零。 */
export function formatTotal(value:number | string) {
  if (typeof value === 'string') {
    const [integer, fraction = ''] = value.split('.')
    return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + fraction.padEnd(2,'0')
  }
  return value !== 0 && Math.abs(value) < 1e-20 ? String(value) : amountFormat.format(value)
}

/** 完整筛选结果参与合计，空格和空单元格跳过，混合文本或日期不静默漏算。 */
export function columnTotal(grid: Grid, column: number) {
  const sum = new DecimalSum()
  if (grid.dateCells?.some(/* 判断本列是否含有不可直接合计的日期。 */ ([,c]) => c === column)) return '含日期'
  try {
    for (let i = 1; i < grid.rows.length; i++) {
      const cell = grid.rows[i][column]
      if (cell == null || typeof cell === 'string' && !cell.trim()) continue
      sum.add(cell)
    }
    return formatTotal(sum.value())
  } catch (error) {
    return error instanceof Error && error.message.includes('超出') ? '超出范围' : '含非数值'
  }
}
