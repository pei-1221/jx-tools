import { SSF } from 'xlsx'
import { validDate } from '../domain/dates.ts'
import type { Cell } from '../domain/spreadsheet.ts'
import type { CleaningStep } from './types.ts'

/** 为日期组成部分补足位数。 */
const pad = (value: number) => String(value).padStart(2, '0')

/** Explicit column operation; never infer a century, date order or timezone. */
/** 识别支持的日期输入并统一输出格式。 */
export function normalizeCleaningDate(cell: Cell, step: CleaningStep, date1904: boolean): Cell {
  if (cell === null || cell === '') return cell
  let year: number,
    month: number,
    day: number,
    time = ''
  const text = String(cell)
    .trim()
    .replace(/[０-９]/g, /* 将全角数字还原为半角后再解析中文日期。 */ (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[／．－：]/g, /* 为当前匹配生成替换内容，读取({ '／': '/', '．': '.', '－': '-', '：': ':' })[c]。 */ (c) => ({ '／': '/', '．': '.', '－': '-', '：': ':' })[c]!)
  const compact = /^(\d{4})(\d{2})(\d{2})$/.exec(text)
  if (compact && step.dateInput !== 'excel') {
    ;[, year, month, day] = compact.map(Number)
  } else if (typeof cell === 'number' || step.dateInput === 'excel') {
    if (typeof cell !== 'number' && !/^\d+(?:\.\d+)?$/.test(text))
      throw new Error('Excel序号模式只接受数字或数字文本，原值保留')
    const serial = typeof cell === 'number' ? cell : Number(text)
    const whole = Math.floor(serial)
    if (
      !Number.isFinite(serial) ||
      serial < (date1904 ? 0 : 1) ||
      serial >= (date1904 ? 2957004 : 2958466)
    )
      throw new Error('Excel日期序号超出有效范围，原值保留')
    if (!date1904 && whole === 60) throw new Error('1900-02-29并不存在，原值保留')
    if (!Number.isInteger(serial)) {
      if (step.dateTime !== 'preserve') throw new Error('日期数值含时间，原值保留')
      const seconds = (serial - whole) * 86400
      const rounded = Math.round(seconds)
      if (Math.abs(seconds - rounded) > 0.0001 || rounded >= 86400)
        throw new Error('日期序号含小数秒或跨日精度不明确，原值保留')
      time = [Math.floor(rounded / 3600), Math.floor(rounded / 60) % 60, rounded % 60]
        .map(pad)
        .join(':')
    }
    const parsed = SSF.parse_date_code(whole, { date1904 })
    if (!parsed) throw new Error('Excel日期序号无效，原值保留')
    ;({ y: year, m: month, d: day } = parsed)
  } else {
    if (typeof cell !== 'string') throw new Error('该类型不能识别为日期，原值保留')
    let date = text
    const timestamp = /^(.*?)[ T]+(\d{1,2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?$/.exec(text)
    if (timestamp) {
      if (step.dateTime !== 'preserve') throw new Error('日期含时间，原值保留')
      const [, datePart, hour, minute, second = '0', fraction = ''] = timestamp
      if (Number(hour) > 23 || Number(minute) > 59 || Number(second) > 59)
        throw new Error('日期中的时间不存在，原值保留')
      date = datePart
      time = [Number(hour), Number(minute), Number(second)].map(pad).join(':') + fraction
    } else if (/[T ]\d{1,2}:|Z$|[+-]\d{2}:\d{2}$/.test(text)) {
      throw new Error('时间或时区格式不支持；不会截断时间或自动换时区')
    }
    if (/^\d+(?:\.\d+)?$/.test(date) && !/^\d{8}$/.test(date))
      throw new Error('数字文本不是8位年月日；如为Excel序号，请在更多日期设置中选择Excel序号')
    const ymd =
      /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(date) ??
      /^(\d{4})(年)(\d{1,2})月(\d{1,2})日?$/.exec(date)
    const digits = /^(\d{4})(\d{2})(\d{2})$/.exec(date)
    if (ymd) [, year, , month, day] = ymd.map(Number)
    else if (digits) [, year, month, day] = digits.map(Number)
    else {
      const short = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})$/.exec(date)
      if (!short || !step.dateOrder || step.dateOrder === 'reject')
        throw new Error('日期顺序不明确；请选择月/日/年或日/月/年，原值保留')
      year = Number(short[4])
      if (short[4].length === 2) {
        if (step.twoDigitYearBase === undefined)
          throw new Error('两位年份世纪不明确，请选择世纪或补全四位年份')
        year += step.twoDigitYearBase
      }
      month = Number(short[step.dateOrder === 'mdy' ? 1 : 3])
      day = Number(short[step.dateOrder === 'mdy' ? 3 : 1])
    }
  }
  if (month < 1 || month > 12) throw new Error('月份 '+month+' 无效')
  const normalized = `${year}-${pad(month)}-${pad(day)}`
  if (year < 1900 || year > 9999 || !validDate(normalized))
    throw new Error('日期不存在或年份不在1900—9999范围，原值保留')
  const formatted =
    step.format === 'YYYY/MM/DD'
      ? normalized.replace(/-/g, '/')
      : step.format === 'YYYY年MM月DD日'
        ? `${year}年${pad(month)}月${pad(day)}日`
        : normalized
  return formatted + (time ? ' ' + time : '')
}
