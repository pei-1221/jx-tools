import {decimalFraction, formulaNumber, operate, type Fraction} from './formula-fraction.ts'
import type { Cell } from '../domain/spreadsheet.ts'

/** 对引用列和数值使用同一数值规则，空白或非数值交由用户确认。 */
export function numeric(cell: Cell | undefined): number {
  if (typeof cell === 'number' && Number.isFinite(cell)) return cell
  if (typeof cell === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(cell.trim())) {
    const value = Number(cell)
    if (Number.isFinite(value)) return value
  }
  throw new Error('含空白或非数值，请先筛选或转换。')
}

/** 仅解析四则运算、括号和方括号字段，以预编译函数逐行计算。 */
export function compileFormula(source: string, headers: string[]) {
  const syntax = /\s*(\[(?:[^\]]|\]\])+\]|\d+(?:\.\d*)?|\.\d+|[()+*/-])/gy
  const tokens: string[] = []
  const formula = source.trim().replace(/^=/, '').trim()
  for (let offset = 0; offset < formula.length;) {
    syntax.lastIndex = offset
    const token = syntax.exec(formula)
    if (!token || tokens.length >= 200) throw new Error('请使用列名、数字、四则运算和括号，最多 200 项。')
    tokens.push(token[1])
    offset = syntax.lastIndex
  }
  type Expr = (row: Cell[]) => Fraction
  let pos = 0
  /** 解析单个数值、正负号、字段或括号。 */
  function atom(): Expr {
    const token = tokens[pos++]
    if (token === '-') {
      const next=atom()
      return /* 仅反转分子符号以保留精确值。 */ row => {const value=next(row);return {...value,numerator:-value.numerator}}
    }
    if (token === '+') return atom()
    if (token === '(') {
      const nested = expression(1)
      if (tokens[pos++] !== ')') throw new Error('请补全右括号。')
      return nested
    }
    if (token?.startsWith('[')) {
      const index = headers.indexOf(token.slice(1, -1).replaceAll(']]', ']'))
      if (index < 0) throw new Error('找不到字段 ' + token)
      return /* 从当前行取出字段并按十进制读取。 */ row => {
        const cell=row[index]
        const value=numeric(cell)
        return decimalFraction(typeof cell==='string' ? cell.trim() : String(value))
      }
    }
    if (!token || !/^[\d.]/.test(token)) throw new Error('请填写完整的计算公式。')
    numeric(token)
    const value = decimalFraction(token)
    return /* 常量表达式复用预先解析的值。 */ () => value
  }
  /** 按优先级结合左右操作数。 */
  function expression(level: number): Expr {
    let node = atom()
    while (true) {
      const op = tokens[pos]
      const priority = op === '+' || op === '-' ? 1 : op === '*' || op === '/' ? 2 : 0
      if (priority < level) break
      pos++
      const left = node, right = expression(priority + 1)
      node = /* 用精确分数计算当前二元运算。 */ row => operate(left(row),op,right(row))
    }
    return node
  }
  const calc = expression(1)
  if (pos !== tokens.length) throw new Error('运算符或括号的位置有误。')
  return /* 完成整条公式后转换为可存储数值。 */ (row:Cell[]) => formulaNumber(calc(row))
}
