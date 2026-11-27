import type { Cell } from './spreadsheet'

export type Decimal = { units: bigint; places: number }
type Group = { amount: Decimal; count: number }

/** 将金额文本拆成大整数与小数位数，供精确求和，同时拒绝非数值及超界指数。 */
export function decimal(value: Cell | undefined): Decimal | undefined {
  const text = typeof value === 'number' || typeof value === 'string' ? String(value).trim() : ''
  const match = /^([+-]?)(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:e([+-]?\d+))?$/i.exec(text)
  if (!match || !Number.isFinite(Number(text))) return
  const [, sign, whole = '', fraction = match[4] ?? '', , exponent = '0'] = match
  const places = fraction.length - Number(exponent)
  if (Math.abs(places) > 324) return
  return { units: BigInt(sign + whole + fraction), places }
}

/** 先对齐小数位再做整数加法，避免金额分组内出现浮点累计误差。 */
export function add(left: Decimal, right: Decimal): Decimal {
  const places = Math.max(left.places, right.places)
  return {
    units: left.units * 10n ** BigInt(places - left.places) + right.units * 10n ** BigInt(places - right.places),
    places,
  }
}

/** 按 Excel 的十五位有效数字试算往返，精度会变化的金额拒绝导出。 */
export function exportableAmount({ units, places }: Decimal): number {
  const value = Number(`${units}e${-places}`)
  const roundTrip = decimal(value.toPrecision(15))
  if (!roundTrip || add({ units: -units, places }, roundTrip).units !== 0n) {
    throw new Error('汇总金额超出 XLSX 可准确表示的精度。')
  }
  return value
}

/** 按分组键汇总金额与条数，跳过整行空白；非空行缺分组或金额时提供具体行号。 */
export function summarizeRows(rows: Cell[][], groupColumn: number, amountColumn: number): Cell[][] {
  const width = rows[0]?.length ?? 0
  if (groupColumn < 0 || amountColumn < 0 || groupColumn >= width || amountColumn >= width || groupColumn === amountColumn) {
    throw new Error('请选择不同的分组列和金额列。')
  }
  const groups = new Map<Cell, Group>()
  let total: Decimal = { units: 0n, places: 0 }
  for (let index = 1; index < rows.length; index++) {
    const row = rows[index]
    if (row.every(/* 整行为空才可跳过，避免漏报部分填写的错误记录。 */ cell => cell === null || cell === '')) continue
    const key = row[groupColumn] ?? null
    if (key === null || (typeof key === 'string' && !key.trim())) throw new Error(`第 ${index + 1} 行分组为空。`)
    const amount = decimal(row[amountColumn])
    if (!amount) throw new Error(`第 ${index + 1} 行金额为空或不是支持的数值。`)
    const group = groups.get(key) ?? { amount: { units: 0n, places: 0 }, count: 0 }
    group.amount = add(group.amount, amount)
    group.count++
    groups.set(key, group)
    total = add(total, amount)
  }
  if (!groups.size) throw new Error('没有可汇总的数据行。')
  const result: Cell[][] = [[rows[0][groupColumn] || '分组', '金额合计', '记录条数']]
  let count = 0
  for (const [key, group] of groups) {
    result.push([key, exportableAmount(group.amount), group.count])
    count += group.count
  }
  result.push(['总计', exportableAmount(total), count])
  return result
}
