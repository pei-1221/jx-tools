/** 以十进制位数对齐后累计，避免每加一笔就引入二进制浮点尾差。 */
export class DecimalSum {
  private units = 0n
  private scale = 0

  add(value: number) {
    const [mantissa, exponent = '0'] = String(value).split('e')
    const [whole, fraction = ''] = mantissa.split('.')
    const scale = fraction.length - Number(exponent)
    if (scale > this.scale) {
      this.units *= 10n ** BigInt(scale - this.scale)
      this.scale = scale
    }
    this.units += BigInt(whole + fraction) * 10n ** BigInt(this.scale - scale)
  }

  /** 表格沿用数值单元格，只在完成全部累加后转回数值。 */
  value() {
    const value = Number(this.units.toString() + 'e-' + this.scale)
    if (!Number.isFinite(value)) throw new Error('汇总结果超出数值范围。')
    return value
  }
}
