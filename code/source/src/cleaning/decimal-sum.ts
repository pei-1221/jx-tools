import type { Cell } from '../domain/spreadsheet.ts'
import { numeric } from './arithmetic.ts'

/** 以十进制位数对齐后累计，输入是金额文本时直接保留其有效数字。 */
export class DecimalSum {
  private units = 0n
  private scale = 0

  /** 校验金额并换算到共同的小数位数，保留科学计数法数值的实际数量级。 */
  add(cell: Cell | undefined) {
    const number = numeric(cell)
    const text = typeof cell === 'string' ? cell.trim() : String(number)
    const [mantissa, exponent = '0'] = text.split('e')
    const [whole, decimal = ''] = mantissa.split('.')
    const fraction = decimal.replace(/0+$/, '')
    const scale = fraction.length - Number(exponent)
    if (scale > this.scale) {
      this.units *= 10n ** BigInt(scale - this.scale)
      this.scale = scale
    }
    this.units += BigInt((whole + fraction).replace(/^[+-]?$/, '0')) * 10n ** BigInt(this.scale - scale)
  }

  /** 一般金额保留数值类型；超过工作表数值精度时让 XLSX 明确保存为精确文本。 */
  value(): number | string {
    if (this.units === 0n) return 0
    const digits = (this.units < 0n ? -this.units : this.units).toString().padStart(this.scale + 1, '0')
    const whole = this.scale ? digits.slice(0, -this.scale) : digits
    const fraction = this.scale ? digits.slice(-this.scale).replace(/0+$/, '') : ''
    const exact = (this.units < 0n ? '-' : '') + whole + (fraction ? '.' + fraction : '')
    const numericValue = Number(exact)
    if (!Number.isFinite(numericValue)) throw new Error('汇总结果超出数值范围。')
    const significant = (whole + fraction).replace(/^0+|0+$/g, '').length
    if (significant > 15 || numericValue === 0) return exact
    const [coefficient, exponent = '0'] = String(numericValue).split('e')
    const [integer, decimal = ''] = coefficient.split('.')
    const shift = this.scale + Number(exponent) - decimal.length
    const stored = BigInt(integer + decimal)
    const matches = shift >= 0 ? stored * 10n ** BigInt(shift) === this.units
      : stored === this.units * 10n ** BigInt(-shift)
    return matches ? numericValue : exact
  }
}
