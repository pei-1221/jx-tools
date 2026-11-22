import { validDate } from '../domain/dates.ts'
import type { Cell } from '../domain/spreadsheet.ts'
import type { CleaningStep } from './types.ts'

// Adapted from the user's legacy workbench pure functions; no DOM or global workbook state.
/** 把支持的全角字符转换为半角。 */
const halfWidth = (text: string) =>
  text
    .replace(/[！-～]/g, /* 先把全角字母、数字和标点归入常见半角形式再校验标识。 */ (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\u3000/g, ' ')

/** 规范手机号输入并处理无法识别的格式。 */
export function normalizePhone(cell: Cell, step: CleaningStep): Cell {
  if (cell === null || cell === '') return cell
  if (
    typeof cell !== 'string' &&
    !(typeof cell === 'number' && Number.isSafeInteger(cell) && cell >= 0)
  )
    throw new Error('手机号需为文本或安全非负整数，原值保留')
  const raw = halfWidth(String(cell)).trim()
  if (/[转分机xX#/,;；，、]/.test(raw)) throw new Error('包含分机或多个号码，原值保留')
  let depth = 0
  for (const c of raw) {
    if (c === '(') depth++
    if (c === ')') depth--
    if (depth < 0 || depth > 1) throw new Error('号码括号不完整，原值保留')
  }
  if (depth) throw new Error('号码括号不完整，原值保留')
  let digits = raw.replace(/[\s\u200b-\u200d\ufeff()\-‐‑–—]/g, '')
  if (!/^\+?\d+$/.test(digits)) throw new Error('号码包含无法识别的字符，原值保留')
  if (step.phoneRegion === 'generic') return digits
  if (digits.startsWith('+86')) digits = digits.slice(3)
  else if (digits.startsWith('0086')) digits = digits.slice(4)
  else if (/^861\d{10}$/.test(digits)) digits = digits.slice(2)
  else if (digits.startsWith('+') || digits.startsWith('00'))
    throw new Error('不是中国大陆国家码；可选择仅整理分隔符，原值保留')
  if (/^1[3-9]\d+$/.test(digits) && digits.length !== 11)
    throw new Error('手机号'+(digits.length<11?'少':'多')+Math.abs(11-digits.length)+'位')
  if (!/^1[3-9]\d{9}$/.test(digits)) throw new Error('不符合大陆常见11位手机号结构，原值保留')
  return step.phoneOutput === 'international' ? '+86' + digits : digits
}

/** 按证件字段规则规范输入。 */
export function normalizeCertificate(cell: Cell, step: CleaningStep): Cell {
  if (cell === null || cell === '') return cell
  if (typeof cell !== 'string') throw new Error('证件号必须为文本；数值可能已丢失精度，不猜测还原')
  const text = cell
    .replace(/[\s\u200b\ufeff]/gu, '')
    .replace(/[０-９ｘＸ]/g, /* 统一身份证中的全角数字和末位校验字符。 */ (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .toUpperCase()
  if (step.certificateMode === 'generic') {
    if (!/^[A-Z0-9-]{1,64}$/.test(text)) throw new Error('通用证件仅整理英数及横线，不判断真实性')
    return text
  }
  if (!/^[1-9]\d{16}[\dX]$/.test(text))
    throw new Error('仅校验18位居民身份证文本；不补位、不转换15位号码')
  const birthday = `${text.slice(6, 10)}-${text.slice(10, 12)}-${text.slice(12, 14)}`
  if (Number(text.slice(6, 10)) < 1800 || !validDate(birthday) || text.slice(14, 17) === '000')
    throw new Error('身份证出生日期或顺序码无效，原值保留')
  const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
  const check = '10X98765432'[
    weights.reduce(/* 累计 weights 中的每一项，合并 sum 和 weight * Number(text[i])。 */ (sum, weight, i) => sum + weight * Number(text[i]), 0) % 11
  ]
  if (check !== text[17]) throw new Error('身份证校验位不符，原值保留，不自动修改号码')
  return text
}

/** 按邮箱字段规则规范输入。 */
export function normalizeEmail(cell: Cell): Cell {
  if (cell === null || cell === '') return cell
  if (typeof cell !== 'string') throw new Error('邮箱必须为文本，原值保留')
  const text = cell.trim(),
    parts = text.split('@')
  if (parts.length !== 2) throw new Error('单元格须为一个邮箱，不拆分多个地址')
  const [local, domain] = parts
  if (
    !/^[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~.]+$/.test(local) ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    local.length > 64 ||
    domain.length > 253 ||
    text.length > 254 ||
    domain.split('.').length < 2 ||
    domain
      .split('.')
      .some(
        /** 逐级验证邮箱域名标签，异常的地址保留待核对。 */
        (part) =>
          !part || part.length > 63 || !/^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/.test(part)
      )
  )
    throw new Error('不符合本版常见邮箱格式；特殊或国际化邮箱保留待核对')
  return local + '@' + domain.toLowerCase()
}
