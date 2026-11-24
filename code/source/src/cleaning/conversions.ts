import type { Cell } from '../domain/spreadsheet.ts'
import type { CleaningStep } from './types.ts'
import { decimalFraction, formulaNumber } from './formula-fraction.ts'
import { timeText } from '../domain/attendance-data.ts'
import { normalizeCleaningDate } from './date-conversion.ts'
import { normalizePhone, normalizeCertificate, normalizeEmail } from './identity-conversion.ts'
/** Decimal half-away-from-zero rounding; avoid binary toFixed surprises such as 1.005. */
/** 按指定精度对十进制值取舍。 */
function roundDecimal(value: number, digits: number): number {
  const [mantissa, exponent = '0'] = String(Math.abs(value)).toLowerCase().split('e')
  const fraction = mantissa.split('.')[1]?.length ?? 0
  const scale = fraction - Number(exponent)
  if (digits >= scale) return value
  const divisor = 10n ** BigInt(scale - digits)
  const coefficient = BigInt(mantissa.replace('.', ''))
  const rounded = (coefficient + divisor / 2n) / divisor
  const result = ((value < 0 ? -1 : 1) * Number(rounded)) / 10 ** digits
  if (!Number.isFinite(result)) throw new Error('舍入结果超出范围，原值保留')
  return result
}
/** 按单项清洗规则转换单元格，保留数值、日期和文本各自的处理约束，无法转换时报告异常。 */
export function convertCell(cell: Cell, step: CleaningStep, date1904: boolean): Cell {
  if (
    step.operation === 'required' &&
    (cell === null || (typeof cell === 'string' && !cell.trim()))
  )
    throw new Error('必填字段为空，请核对后填写')
  if (cell === null || cell === '') return cell
  const text = String(cell)
  switch (step.operation) {
    case 'trim':
      return typeof cell === 'string' ? text.trim() : cell
    case 'invisible':
      return typeof cell === 'string'
        ? Array.from(text)
            .filter(/* 按当前字符清理规则决定是否保留每个字符。 */ (character) => {
              const code = character.charCodeAt(0)
              return !(
                (code < 32 && ![9, 10, 13].includes(code)) ||
                [127, 8203, 65279].includes(code)
              )
            })
            .join('')
        : cell
    case 'collapseSpaces':
      return typeof cell === 'string' ? text.replace(/[ \u00A0\u3000]+/g, ' ') : cell
    case 'removeSpaces':
      return typeof cell === 'string' ? text.replace(/[ \u00A0\u3000]/g, '') : cell
    case 'upper':
      return typeof cell === 'string' ? text.toUpperCase() : cell
    case 'lower':
      return typeof cell === 'string' ? text.toLowerCase() : cell
    case 'halfWidth':
      return typeof cell === 'string'
        ? text
            .replace(/[！-～]/g, /* 将全角可打印字符转换为对应的半角码位。 */ (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
            .replace(/\u3000/g, ' ')
        : cell
    case 'fullWidth':
      return typeof cell === 'string'
        ? text
            .replace(/[!-~]/g, /* 将半角可打印字符转换为对应的全角码位。 */ (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0))
            .replace(/ /g, '\u3000')
        : cell
    case 'replace':
      return typeof cell === 'string' ? text.split(step.value!).join(step.replacement!) : cell
    case 'number':
    case 'amount':
    case 'percent': {
      if (typeof cell === 'boolean') throw new Error('布尔值不转换为数字')
      if (typeof cell === 'number') return cell
      let raw = text.trim()
      if (step.operation === 'amount') {
        if (step.value === 'auto')
          raw = raw
            .replace(/^([+-]?)\s*[¥￥]\s*/, '$1')
            .replace(/\s*元$/, '')
            .trim()
        else if (step.value === '元') raw = raw.endsWith('元') ? raw.slice(0, -1).trim() : raw
        else raw = raw.startsWith(step.value!) ? raw.slice(step.value!.length).trim() : raw
      }
      const percentage = step.operation === 'percent'
      if (percentage && !raw.endsWith('%')) throw new Error('缺少百分号，原值保留')
      if (percentage) raw = raw.slice(0, -1).trim()
      if (!/^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw))
        throw new Error('无法确认数值格式，原值保留')
      raw = raw.replace(/,/g, '')
      if (typeof cell === 'string' && /^[+-]?0\d/.test(raw))
        throw new Error('疑似带前导零的编码，原值保留')
      if (raw.replace(/[^0-9]/g, '').replace(/^0+/, '').length > 15)
        throw new Error('超过15位有效数字，原值保留')
      if (percentage) {
        const fraction = decimalFraction(raw)
        return formulaNumber({ numerator: fraction.numerator, denominator: fraction.denominator * 100n })
      }
      const value = Number(raw)
      if (!Number.isFinite(value)) throw new Error('数值超出范围')
      return value
    }
    case 'round': {
      if (typeof cell !== 'number' || !Number.isFinite(cell))
        throw new Error('仅处理已经是数字的单元格')
      return roundDecimal(cell, step.digits!)
    }
    case 'date':
      return normalizeCleaningDate(cell, step, date1904)
    case 'phone':
      return normalizePhone(cell, step)
    case 'certificate':
      return normalizeCertificate(cell, step)
    case 'email':
      return normalizeEmail(cell)
    case 'time': {
      const time = timeText(cell)
      if (!time) throw new Error('时间为空或无法识别')
      if (step.format === 'HH:mm' && !time.endsWith(':00'))
        throw new Error('含秒数，不能无提示丢弃，原值保留')
      return step.format === 'HH:mm' ? time.slice(0, 5) : time
    }
    default:
      return cell
  }
}
