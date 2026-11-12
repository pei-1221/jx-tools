import { utils } from 'xlsx'
import type { AttendanceMapping, DataVersion } from '../project.ts'
import { normalizeAttendance } from '../attendance-data.ts'
import { monthDates, seconds } from './time.ts'
import type { AttendanceSource, Employee, ImportIssue, SourcePunch } from './types.ts'
import type { Cell } from '../spreadsheet.ts'

const text = (c: Cell | undefined) => String(c ?? '').trim()
const marker = (c: Cell | undefined, label: string) => text(c).replace(/[:：\s]/g, '') === label
export function isBlockSheet(rows: Cell[][]): boolean {
  return rows.some(
    (row) => row.some((c) => marker(c, '工号')) && row.some((c) => marker(c, '姓名'))
  )
}
function timeTokens(value: Cell): number[] {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || value >= 1 || Math.round(value * 86400) >= 86400)
      throw Error('时间数值不是有效的当日 Excel 时间')
    return [Math.round(value * 86400)]
  }
  const raw = text(value)
  const pattern = /\d{1,2}[:：]\d{2}(?:[:：]\d{2})?/g
  const tokens = [...raw.matchAll(pattern)]
  // Reject any unparsed content. Never silently drop a malformed punch.
  if (!tokens.length || raw.replace(pattern, '').replace(/[\s,，;；、]/g, ''))
    throw Error('含无法识别的打卡内容，请核对原单元格')
  return tokens.map((m) => seconds(m[0]))
}
export function readAttendanceSource(
  data: DataVersion,
  month: string,
  mapping: AttendanceMapping
): AttendanceSource {
  const dates = monthDates(month)
  if (!isBlockSheet(data.rows)) {
    const n = normalizeAttendance(data, mapping)
    const members = [
      ...new Set(n.members.filter((x) => x.date.startsWith(month + '-')).map((x) => x.employee)),
    ]
    const punches: SourcePunch[] = n.rows.slice(1).flatMap((r, i) =>
      String(r[1]).startsWith(month + '-')
        ? [
            {
              id: `${data.id}:mapped:${i}`,
              employee: String(r[0]),
              date: String(r[1]).slice(0, 10),
              seconds: seconds(String(r[1]).slice(11)),
              cell: `源表第${n.sourceRows[i]}行`,
              raw: String(r[1]),
            },
          ]
        : []
    )
    return {
      layout: 'mapped',
      employees: members.map((id) => ({ id, name: id, department: '' })),
      punches,
      occupiedCells: punches.length,
      issues: n.issues.map((i) => ({ cell: `源表第${i.row}行`, message: i.message, raw: '' })),
    }
  }
  const employees = new Map<string, Employee>(),
    punches: SourcePunch[] = [],
    issues: ImportIssue[] = []
  const headers = data.rows.flatMap((r, i) =>
    r.some((c) => marker(c, '工号')) && r.some((c) => marker(c, '姓名')) ? [i] : []
  )
  let occupiedCells = 0
  for (let row = 0; row < (headers[0] ?? 0); row++) {
    if (data.rows[row].some((cell) => text(cell) !== ''))
      issues.push({
        cell: `第${row + 1}行`,
        message: '首个员工区块前存在未识别内容，请核对数据源格式',
        raw: data.rows[row].map(text).join(' '),
      })
  }
  for (const [block, start] of headers.entries()) {
    const header = data.rows[start],
      end = headers[block + 1] ?? data.rows.length
    const value = (label: string) => text(header[header.findIndex((c) => marker(c, label)) + 1])
    const employee = {
      id: value('工号'),
      name: value('姓名'),
      department: header.some((c) => marker(c, '部门')) ? value('部门') : '',
    }
    if (!employee.id || !employee.name) {
      issues.push({
        cell: `第${start + 1}行`,
        message: '员工工号或姓名缺失',
        raw: header.map(text).join(' '),
      })
      continue
    }
    const previous = employees.get(employee.id)
    if (
      previous &&
      (previous.name !== employee.name || previous.department !== employee.department)
    )
      issues.push({
        cell: `第${start + 1}行`,
        employee: employee.id,
        message: '同一工号对应不同姓名或部门',
        raw: header.map(text).join(' '),
      })
    employees.set(employee.id, employee)
    const dayRow = data.rows[start + 1] ?? []
    const columns = dayRow.flatMap((cell, column) =>
      /^\d{1,2}$/.test(text(cell)) && +text(cell) >= 1 && +text(cell) <= 31
        ? [{ column, day: +text(cell) }]
        : []
    )
    if (!columns.length)
      issues.push({
        cell: `第${start + 2}行`,
        employee: employee.id,
        message: '员工区块缺少日期行',
        raw: dayRow.map(text).join(' '),
      })
    if (new Set(columns.map((c) => c.day)).size !== columns.length)
      issues.push({
        cell: `第${start + 2}行`,
        employee: employee.id,
        message: '日期列重复，请检查月表结构',
        raw: dayRow.map(text).join(' '),
      })
    const dateColumns = new Set(columns.map((c) => c.column))
    for (let row = start + 2; row < end; row++) {
      // The supported format has only punch cells between employee headers.
      for (let column = 0; column < data.rows[row].length; column++) {
        const raw = data.rows[row][column]
        if (text(raw) === '') continue
        const cell = utils.encode_cell({ r: row, c: column })
        if (!dateColumns.has(column)) {
          issues.push({
            cell,
            employee: employee.id,
            message: '日期列以外存在内容，未作为打卡读取',
            raw: text(raw),
          })
          continue
        }
        occupiedCells++
        const day = columns.find((c) => c.column === column)!.day
        if (day > dates.length) {
          issues.push({
            cell,
            employee: employee.id,
            message: '该日号在所选月份不存在，请确认年月',
            raw: text(raw),
          })
          continue
        }
        try {
          timeTokens(raw).forEach((s, index) =>
            punches.push({
              id: `${data.id}:${cell}:${index}`,
              employee: employee.id,
              date: dates[day - 1],
              seconds: s,
              cell: `${data.sheetName}!${cell}`,
              raw: String(raw),
            })
          )
        } catch (error) {
          issues.push({
            cell,
            employee: employee.id,
            message: error instanceof Error ? error.message : '时间无效',
            raw: text(raw),
          })
        }
      }
    }
  }
  return { layout: 'blocks', employees: [...employees.values()], punches, issues, occupiedCells }
}
