import { utils } from 'xlsx'
import { suggestMapping, type AttendanceMapping, type DataVersion } from '../project.ts'
import { normalizeAttendance } from '../attendance-data.ts'
import { monthDates, seconds } from './time.ts'
import type { AttendanceSource, Employee, ImportIssue, SourcePunch } from './types.ts'
import type { Cell } from '../spreadsheet.ts'

const text = /* 将缺失单元格按空串处理并去除标签两端空白。 */ (c: Cell | undefined) => String(c ?? '').trim()
const marker = /* 允许中文冒号、英文冒号和空格出现在字段标签中。 */ (c: Cell | undefined, label: string) => text(c).replace(/[:：\s]/g, '') === label
/** 区块月表将字段和值横向成对排放，下一行是日号。逐条打卡表即使也有工号和姓名列，仍使用用户的列映射。 */
function isEmployeeHeader(row: Cell[], nextRow: Cell[] = []): boolean {
  const idColumn = row.findIndex(/* 定位员工编号标签以判断它与姓名是否各有值列。 */ (cell) => marker(cell, '工号'))
  const nameColumn = row.findIndex(/* 定位姓名标签以区分相邻列名和横排的员工资料。 */ (cell) => marker(cell, '姓名'))
  if (idColumn < 0 || nameColumn < 0 || Math.abs(idColumn - nameColumn) <= 1) return false
  // 平铺表头中的时间或日期是列名，下一行的数字工号不能充当区块的日号。
  const mapping = suggestMapping([row])
  if (mapping.stamp >= 0 || mapping.arrival >= 0 || mapping.departure >= 0 || mapping.date >= 0) return false
  const hasCalendarRow = nextRow.some(/* 日期行可在日号旁带有“日期”、星期等辅助文字。 */ (cell) =>
    /^(?:0?[1-9]|[12]\d|3[01])$/.test(text(cell)))
  return hasCalendarRow || [idColumn, nameColumn].every(/* 带冒号的成对标签也能标识日期行缺失的员工块。 */ (column) => /[:：]$/.test(text(row[column])))
}

/** 扫描各行以兼容首个员工前有报表标题的月表。 */
export function isBlockSheet(rows: Cell[][]): boolean {
  return rows.some(/* 从标题行之后也能识别首个员工区块。 */ (row, index) => isEmployeeHeader(row, rows[index + 1]))
}
/* 把文本内的多个卡点或 Excel 当日小数转换成秒，混有无效文本时整格报错。 */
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
  return tokens.map(/* 逐个验证时分秒，保持同格多卡的先后次序。 */ (m) => seconds(m[0]))
}
/* 按月解析平铺或区块考勤表，保留卡点来源，供人工核对原始记录。 */
export function readAttendanceSource(
  data: DataVersion,
  month: string,
  mapping: AttendanceMapping,
  includeRosterLabels = true
): AttendanceSource {
  const dates = monthDates(month)
  if (!isBlockSheet(data.rows)) {
    const n = normalizeAttendance(data, mapping)
    const members = [
      ...new Set(n.members.filter(/* 仅将本月在表中出现的员工纳入名单。 */ (x) => x.date.startsWith(month + '-')).map(/* 用映射列的员工标识去重。 */ (x) => x.employee)),
    ]
    const punches: SourcePunch[] = n.rows.slice(1).flatMap(/* 保留本月的每张卡及其在原工作表上的行号。 */ (r, i) =>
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
    // 只从当前月份的有效员工行读取姓名和部门，跨月调动不会污染本月匹配。
    function labels(headers:string[]){
      if (!includeRosterLabels) return new Map<string,string>()
      const columns=data.rows[0]?.flatMap((v,i)=>headers.includes(String(v).trim())?[i]:[])??[]
      const values=new Map<string,string>()
      if(columns.length!==1)return values
      for(const m of n.members){
        if(!m.date.startsWith(month+'-'))continue
        const value=String(data.rows[m.row]?.[columns[0]]??'').trim()
        if(value)values.set(m.employee,!values.has(m.employee)||values.get(m.employee)===value?value:'')
      }
      return values
    }
    const depts=labels(['部门','所属部门','部门名称']),names=labels(['姓名','员工姓名'])
    return {
      layout: 'mapped',
      employees: members.map(/* 平铺映射未提供独立的姓名或部门时以员工标识展示。 */ (id) => ({ id, name: names.get(id)||id, department: depts.get(id)??'' })),
      punches,
      occupiedCells: punches.length,
      issues: n.issues.map(/* 将字段格式错误关联回原表行。 */ (i) => ({ cell: `源表第${i.row}行`, message: i.message, raw: '' })),
    }
  }
  const employees = new Map<string, Employee>(),
    punches: SourcePunch[] = [],
    issues: ImportIssue[] = []
  const headers = data.rows.flatMap(/* 记录各员工块起始行，下一块起点即当前块边界。 */ (r, i) =>
    isEmployeeHeader(r, data.rows[i + 1]) ? [i] : []
  )
  let occupiedCells = 0
  for (let row = 0; row < (headers[0] ?? 0); row++) {
    if (data.rows[row].some(/* 首个区块之前含数据的行也须供人工核对。 */ (cell) => text(cell) !== ''))
      issues.push({
        cell: `第${row + 1}行`,
        message: '首个员工区块前存在未识别内容，请核对数据源格式',
        raw: data.rows[row].map(text).join(' '),
      })
  }
  for (const [block, start] of headers.entries()) {
    const header = data.rows[start],
      end = headers[block + 1] ?? data.rows.length
    const value = /* 读取同一行中紧跟指定标签的员工资料。 */ (label: string) => text(header[header.findIndex(/* 查找字段的位置，不假设部门或姓名使用固定列号。 */ (c) => marker(c, label)) + 1])
    const employee = {
      id: value('工号'),
      name: value('姓名'),
      department: header.some(/* 部门字段可缺省。 */ (c) => marker(c, '部门')) ? value('部门') : '',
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
    const columns = dayRow.flatMap(/* 建立日号到原始列的对应关系，空白间隔列不产生日期。 */ (cell, column) =>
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
    if (new Set(columns.map(/* 检查一天是否被配置到多个列。 */ (c) => c.day)).size !== columns.length)
      issues.push({
        cell: `第${start + 2}行`,
        employee: employee.id,
        message: '日期列重复，请检查月表结构',
        raw: dayRow.map(text).join(' '),
      })
    const dateColumns = new Set(columns.map(/* 记录可接收打卡的列，便于指出落在日期外的内容。 */ (c) => c.column))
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
        const day = columns.find(/* 由当前单元格的原列号还原日历日期。 */ (c) => c.column === column)!.day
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
          timeTokens(raw).forEach(/* 使用单元格坐标与卡点序号标识证据，同一分钟的多次打卡仍可区分。 */ (s, index) =>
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
