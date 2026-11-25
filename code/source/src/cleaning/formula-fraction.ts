/** 公式的中间值以最简分数保存，分母始终为正。 */
export type Fraction = { numerator:bigint; denominator:bigint }

/** 统一符号并约分，连续除法与乘法可在整条公式内精确抵消。 */
function fraction(numerator:bigint, denominator:bigint):Fraction {
  if (denominator===0n) throw new Error('除数为零。')
  if (denominator<0n) { numerator=-numerator; denominator=-denominator }
  let a=numerator<0n ? -numerator : numerator
  let b=denominator
  while (b!==0n) [a,b]=[b,a%b]
  return {numerator:numerator/a,denominator:denominator/a}
}

/** 接收已校验的十进制文本；数值单元格的科学计数法也按十进制还原。 */
export function decimalFraction(text:string):Fraction {
  const [mantissa,exponent='0']=text.split('e')
  const [whole,decimal='']=mantissa.split('.')
  const digits=decimal.replace(/0+$/,'')
  const units=BigInt((whole+digits).replace(/^[+-]$/,'0') || '0')
  const scale=digits.length-Number(exponent)
  if (scale<=0) return {numerator:units*10n**BigInt(-scale),denominator:1n}
  return fraction(units,10n**BigInt(scale))
}

/** 按公式运算符组合分数，不在运算符边界舍入。 */
export function operate(a:Fraction, op:string, b:Fraction):Fraction {
  if (op==='*') return fraction(a.numerator*b.numerator,a.denominator*b.denominator)
  if (op==='/') return fraction(a.numerator*b.denominator,a.denominator*b.numerator)
  const right=b.numerator*a.denominator
  return fraction(a.numerator*b.denominator+(op==='+'?right:-right),a.denominator*b.denominator)
}

/** 有限小数保留原精度；只有循环小数在最终结果按绝对值四舍五入到 12 位。 */
export function formulaNumber({numerator,denominator}:Fraction):number {
  let rest=denominator, twos=0, fives=0
  while (rest%2n===0n) {rest/=2n;twos++}
  while (rest%5n===0n) {rest/=5n;fives++}
  const scale=rest===1n ? Math.max(twos,fives) : 12
  const factor=10n**BigInt(scale)
  const magnitude=numerator<0n ? -numerator : numerator
  const scaled=magnitude*factor
  let units=scaled/denominator
  if (2n*(scaled%denominator)>=denominator) units++
  if (numerator<0n) units=-units
  const value=Number(units.toString()+'e-'+scale)
  if (!Number.isFinite(value)) throw new Error('结果超出数值范围。')
  // 结果列与 XLSX 共用数值单元格，写回前核对可回读精度。
  const stored=decimalFraction(String(value))
  if (stored.numerator*factor!==units*stored.denominator)
    throw new Error('结果超过数值单元格可保存的精度。')
  return value
}
