import { employeeWorkspace } from './attendance-workbench/roster.ts'
import type { AttendanceSaveContext } from './attendance-project.ts'
import { attendanceConfirmation } from './attendance-workbench/attendance-confirmation.ts'
import { dateText, timeText } from './attendance-data.ts'
import { importWorkbook, readWorksheet } from './spreadsheet.ts'
import type { Cell, ExportTable } from './spreadsheet.ts'
import type {
  AttendanceWorkspace,
  AttendanceSource,
  DayResult,
  Supplement,
} from './attendance-workbench/types.ts'
import { absenceTypes, attendanceLabel, canonicalLeaveType, isLegacyLeaveType, normalizeLeaveWorkspace } from './attendance-workbench/types.ts'
import { validateSupplements } from './attendance-workbench/rules.ts'
import { saveSupplement } from './attendance-workbench/records.ts'
import { calculateWorkbench } from './attendance-workbench/calculate.ts'
import { scheduleChangeText, validateScheduleRecord } from './attendance-workbench/day-schedule.ts'
import { isRestDate } from './attendance-workbench/calendar.ts'
import { hours, seconds, showTime } from './attendance-workbench/time.ts'

export const bulkHeaders = [
  '工号',
  '姓名（参考）',
  '日期',
  '当天问题',
  '原始打卡',
  '类型',
  '开始时间',
  '结束时间',
  '核实依据／原因',
]
export type BulkBinding = Pick<
  AttendanceSaveContext,
  'projectId' | 'inputId' | 'month'
>
export type BulkRow = {
  row: number
  raw: Cell[]
  originalType?: Supplement['originalType']
  status: '通过' | '重复' | '错误' | '跳过'
  errors: string[]
  note?: Supplement
  currentProblem?: string
  effect?: string
  selectedPunches?: string
  resultText?: string
  pending?: boolean
}
export type BulkPreview = {
  rows: BulkRow[]
  binding: BulkBinding
  rulesKey: string
  stateKey: string
  metadata: Cell[][]
}
export const workspaceKey = /* 记录预检所依赖的完整工作区快照，保存前检查是否已过期。 */ (w: AttendanceWorkspace) => JSON.stringify(w)
/* 对考勤规则求摘要并写进模板，导入时拒绝其他规则版本。 */
export async function bulkRulesKey(w: AttendanceWorkspace): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(w.rules))
  )
  return Array.from(new Uint8Array(bytes), /* 摘要字节固定输出两位十六进制，避免身份串发生歧义。 */ (n) =>
    n.toString(16).padStart(2, '0')
  ).join('')
}
const text = /* 比较表头及标识时忽略边缘空白，保留工号前导零。 */ (v: Cell | undefined) => String(v ?? '').trim()
const typeNames = [
  '确认出勤',
  '休息日确认',
  '补卡',
  ...absenceTypes,
  '加班',
] as Supplement['type'][]
/* 生成模板身份行，绑定项目、输入版本、月份和规则。 */
function metadata(binding: BulkBinding, key: string): Cell[][] {
  return [
    ['JX批量补充模板', '2'],
    ['项目ID', binding.projectId],
    ['输入版本', binding.inputId],
    ['考勤月份', binding.month],
    ['规则指纹', key],
    [
      '说明',
      '仅新增补充记录，不覆盖原始打卡。工号按文本填写；空白类型且无时间/原因的行跳过。',
    ],
    ['类型', typeNames.map(attendanceLabel).join('、')],
    [
      '填写',
      '开始、结束时间必填；确认出勤采用已有打卡，不生成补卡；补卡开始=结束；其他类型结束须晚于开始。日期YYYY-MM-DD；时间HH:mm或HH:mm:ss，原因必填。',
    ],
    ['待核对记录', '', '', '', '', '在此填写 · 先选类型，再填时间和依据'],
  ]
}
/* 按异常及当天原始证据生成填写模板、异常清单和填写示范。 */
export async function bulkTemplate(
  binding: BulkBinding,
  source: AttendanceSource,
  days: DayResult[],
  w: AttendanceWorkspace
): Promise<ExportTable[]> {
  const abnormal = days.filter(
    /* 选入需核对或涉及迟到早退的日期。 */
    (d) => d.pending || d.lateSeconds > 0 || d.earlySeconds > 0
  )
  const issues: Cell[][] = [
    [
      '工号',
      '姓名',
      '部门',
      '日期',
      '时段',
      '异常明细',
      '全部打卡及来源',
      '采用节点',
    ],
  ]
  for (const d of abnormal) {
    const employee = source.employees.find(/* 根据工号补全异常清单里显示的员工姓名。 */ (e) => e.id === d.employee)!
    const sessions = d.sessions.filter(
      /* 仅展示异常或有迟到早退的班段。 */
      (s) => s.pending || s.lateSeconds > 0 || s.earlySeconds > 0
    )
    for (const s of sessions.length ? sessions : d.sessions.slice(0, 1)) {
      issues.push([
        employee.id,
        employee.name,
        employee.department,
        d.date,
        sessions.length ? s.label : '全天',
        [
          ...d.issues,
          ...s.statuses.filter(/* 提取可以独立列出的迟到早退标签。 */ (x) => x === '迟到' || x === '早退'),
        ].join('；'),
        d.punches
          .map(/* 将打卡时间及源单元格并排列出，方便回查。 */ (p) => showTime(p.seconds) + ' [' + p.cell + ']')
          .join('；'),
        s.selected
          .map(/* 缺失节点明确标记未取卡，已取卡保留坐标。 */ (p) =>
            p ? showTime(p.seconds) + ' [' + p.cell + ']' : '未取卡'
          )
          .join(' / '),
      ])
    }
  }
  const info = metadata(binding, await bulkRulesKey(w))
  const targets = abnormal.map(
    /* 预填异常日只读信息，让填写者直接录入核实结果。 */
    (d) =>
      [
        d.employee,
        source.employees.find(/* 按员工编号查找该行的展示姓名。 */ (e) => e.id === d.employee)!.name,
        d.date,
        d.issues.join('；') || d.statuses.map(attendanceLabel).join('／'),
        d.punches.map(/* 将当日所有卡点整理成模板参考列。 */ (p) => showTime(p.seconds)).join(' '),
        '',
        '',
        '',
        '',
      ] as Cell[]
  )
  return [
    {
      name: '异常清单',
      rows: issues,
      columnWidths: [14, 14, 16, 14, 10, 55, 70, 45],
    },
    {
      name: '补充模板',
      template: templateLayout(),
      rows: [
        ...info,
        bulkHeaders,
        ...(targets.length ? targets : [['', '', '', '', '', '', '', '', '']]),
      ],
      ...templateColumns,
    },
    {
      name: '填写示范',
      rows: [
        ['类型', '开始时间', '结束时间', '填写示例'],
        ['确认出勤', w.rules.points[0].scheduled, w.rules.points[3].scheduled, '休息日确实上班：填写确认范围，按已有打卡计算；缺卡仍待核对'],
        ['排休', w.rules.points[0].scheduled, w.rules.points[3].scheduled, '单位安排全天排休，按员工当天班次填写'],
        ['补卡', w.rules.points[0].scheduled, w.rules.points[0].scheduled, '单个时间点，两列相同'],
        ['事假', w.rules.points[0].scheduled, w.rules.mode === 'four' ? w.rules.points[1].scheduled : w.rules.points[3].scheduled, '个人事务或批单未细分假别，填写获批时段和原事由'],
        ['年假', w.rules.points[0].scheduled, w.rules.mode === 'four' ? w.rules.points[1].scheduled : w.rules.points[3].scheduled, '按已批准的年假时段填写'],
        ['因公外出', w.rules.points[0].scheduled, w.rules.points[3].scheduled, '按核实的外出时间填写'],
        ['说明', '', '', '仅供参考，不参与导入；混合半天保留小时，天数待确认。'],
      ],
      columnWidths: [18, 16, 16, 65],
    },
  ]
}
// 普通模板和错误修正模板共用同一九列布局，第九行分区标题不占用可导入的数据行。
const templateColumns = {
  columnWidths: [11, 15, 16, 25, 30, 17, 14, 14, 28],
  merges: [{ s: { r: 8, c: 0 }, e: { r: 8, c: 4 } }, { s: { r: 8, c: 5 }, e: { r: 8, c: 8 } }],
}
/* 设置模板中参考列、类型下拉及填写区边界。 */
function templateLayout() {
  return { headerRow: 10, referenceColumns: 5, entryRows: 2010,
    typeColumn: 'F', types: typeNames.map(attendanceLabel) }
}
/* 按人员、日期、类型和起止时间判重，理由措辞不影响同一事实。 */
function sameFact(a: Supplement, b: Supplement) {
  return (
    a.employee === b.employee &&
    a.date === b.date &&
    canonicalLeaveType(a.type) === canonicalLeaveType(b.type) &&
    seconds(a.start) === seconds(b.start) &&
    seconds(a.end) === seconds(b.end)
  )
}
/* 输出冲突登记的类型及时间范围，帮助定位。 */
function describe(n: Supplement) {
  return `${attendanceLabel(n.type)} ${n.start}—${n.end}`
}
/* 验证模板身份、格式、重复及冲突，并预演保存后的结果，保持当前工作区不变。 */
export async function inspectBulk(
  bytes: Uint8Array,
  name: string,
  binding: BulkBinding,
  source: AttendanceSource,
  originalWorkspace: AttendanceWorkspace
): Promise<BulkPreview> {
  const w = normalizeLeaveWorkspace(originalWorkspace)
  if (bytes.length > 50 * 1024 * 1024)
    throw Error('模板超过50 MiB，请拆分后导入。')
  if (!/\.(xlsx|xls)$/i.test(name))
    throw Error('请选择本项目导出的XLSX/XLS补充模板；不接受无身份信息的CSV。')
  const book = importWorkbook(bytes, name),
    sheet = book.Sheets['补充模板']
  if (!sheet) throw Error('找不到“补充模板”工作表，请使用本项目导出的模板。')
  const rows = readWorksheet(book, '补充模板'),
    key = await bulkRulesKey(w)
  const expected = metadata(binding, key)
  const legacy = text(rows[0]?.[1]) === '1'
  const headers = legacy ? bulkHeaders.filter(/* 旧版模板缺少原卡和原异常两个参考列。 */ (_, i) => i !== 3 && i !== 4) : bulkHeaders
  const positions = legacy ? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 5, 6, 7, 8]
  const columnLetter = /* 把固定模板列号换成 Excel 列字母，以定位含公式的单元格。 */ (column: number) => String.fromCharCode(65 + column)
  const baseline = new Map(calculateWorkbench(source, binding.month, w).map(/* 按员工及标准日期保存修订前的结果，供逐行预览对照。 */ (day) => [day.employee + '|' + day.date, day]))
  for (let row = 0; row < 10; row++)
    for (let col = 0; col < headers.length; col++)
      if (sheet[String.fromCharCode(65 + col) + (row + 1)]?.f)
        throw Error('模板身份信息或列名含公式，请重新导出模板。')
  for (let i = 0; i < 5; i++)
    if (
      text(rows[i]?.[0]) !== text(expected[i][0]) ||
      text(rows[i]?.[1]) !== (i === 0 && legacy ? '1' : text(expected[i][1]))
    )
      throw Error(
        '模板版本、项目、月份、输入数据或规则不匹配，请重新导出模板。'
      )
  if (!headers.every(/* 列名及位置需与相应模板版本相符。 */ (h, i) => text(rows[9]?.[i]) === h))
    throw Error('模板列名或位置已变更，请保留第10行的原始列名。')
  if (
    rows.slice(10).filter(/* 只将真正填写了业务信息的行计入批量上限。 */ (row) => positions.slice(3).some(/* 类型、时间或依据任一有值即视为填写。 */ (col) => text(row[col])))
      .length > 2000
  )
    throw Error('单次最多2000条补充记录，请拆分模板。')
  const employees = new Map(source.employees.map(/* 用保留前导零的工号索引员工。 */ (e) => [e.id, e]))
  const result: BulkRow[] = rows.slice(10).map(/* 把一条模板输入转换为可显示、可校验的预检结果。 */ (cells, i) => {
    const raw = positions.map(/* 从新旧模板不同位置提取同一组登记字段。 */ (col) => cells[col])
    const row = i + 11
    const display: Cell[] = [raw[0] ?? '', raw[1] ?? '', raw[2] ?? '', '', '', ...raw.slice(3)]
    for (const col of [2, 4, 5]) {
      try {
        if (text(raw[col]))
          display[col < 3 ? col : col + 2] =
            col === 2
              ? dateText(raw[col], !!book.Workbook?.WBProps?.date1904)
              : timeText(raw[col])
      } catch {
        // 保留原单元格，供该行的校验提示及修正模板使用。
      }
    }
    // 与单条登记共用日历日期，从而兼容两种 Excel 日期系统及文本日期。
    const day = baseline.get(text(raw[0]) + '|' + text(display[2]))
    const currentProblem = day?.issues.join('；') || day?.statuses.map(attendanceLabel).join('／') || ''
    display[3] = currentProblem
    display[4] = day?.punches.map(/* 输出参考列中的原始卡点时间，供填写者核实。 */ (p) => showTime(p.seconds)).join(' ') ?? ''
    const enteredType = text(raw[3])
    const currentType = canonicalLeaveType(enteredType)
    const provenance = isLegacyLeaveType(enteredType) ? { originalType: enteredType } : {}
    if (provenance.originalType) display[5] = currentType
    const item: BulkRow = { row, raw: display, status: '通过', errors: [], currentProblem, ...provenance }
    if (raw.slice(3, 7).every(/* 仅有参考信息而没有补充登记内容的行直接跳过。 */ (v) => !text(v))) {
      item.status = '跳过'
      return item
    }
    try {
      for (let c = 0; c < headers.length; c++) {
        const address = columnLetter(c) + row
        if (sheet[address]?.f)
          throw Error(`单元格${address}含公式，请粘贴为值后导入。`)
      }
      const employee = employees.get(text(raw[0]))
      if (!employee) throw Error('工号不存在；工号须按文本保留前导零。')
      if (text(raw[1]) && text(raw[1]) !== employee.name)
        throw Error(
          `姓名与工号不一致；系统姓名为${employee.name}，不会按姓名猜测工号。`
        )
      // 旧模板的“确认休息”与新版“排休”沿用同一记录类型，重复导入仍按同一事实判重。
      const type = currentType === '确认休息' ? '休息日确认' :
        typeNames.find(candidate => candidate === currentType || attendanceLabel(candidate) === currentType)
      if (!type) throw Error('补充类型无效，请按模板列出的类型填写。')
      if (type === '休息日确认') display[5] = attendanceLabel(type)
      if (type === '确认出勤' && (!text(raw[4]) || !text(raw[5])))
        throw Error('确认出勤请填写开始、结束时间。')
      const note: Supplement = type === '确认出勤'
        ? attendanceConfirmation(source, binding.month, w, employee.id, dateText(raw[2], !!book.Workbook?.WBProps?.date1904), text(raw[6]), undefined, { start: timeText(raw[4]), end: timeText(raw[5]) })
        : {
        id: crypto.randomUUID(),
        employee: employee.id,
        date: dateText(raw[2], !!book.Workbook?.WBProps?.date1904),
        type,
        start: timeText(raw[4]),
        end: timeText(raw[5]),
        reason: text(raw[6]),
        ...provenance,
        ...(!legacy ? { confirmSchedule: true as const } : {}),
      }
      validateSupplements([note], source.employees, binding.month)
      const effective=employeeWorkspace(w,source.employees,note.employee,note.date)
      validateScheduleRecord(effective, note)
      item.note = note
      item.effect = scheduleChangeText(effective, isRestDate(note.date, effective.rules), note)
    } catch (c) {
      item.status = '错误'
      item.errors.push(c instanceof Error ? c.message : '无法读取该行。')
    }
    return item
  })
  const valid = result.filter(/* 只对通过字段与排班校验的行进行事实判重。 */ (r) => r.note && r.status === '通过')
  for (let i = 0; i < valid.length; i++) {
    const r = valid[i],
      note = r.note!
    const existing = w.supplements.find(/* 查找已经保存的相同登记。 */ (n) => sameFact(n, note))
    const repeated = valid
      .slice(0, i)
      .find(/* 检查本批次前面是否已录入同一事实。 */ (other) => sameFact(other.note!, note))
    const original =
      note.type === '补卡'
        ? source.punches.find(
            /* 补卡与原始表已有同一卡点时视为重复。 */
            (p) =>
              p.employee === note.employee &&
              p.date === note.date &&
              p.seconds === seconds(note.start)
          )
        : undefined
    if (original || existing || repeated) {
      r.status = '重复'
      r.errors.push(
        original
          ? `与原始打卡 ${showTime(original.seconds)} [${original.cell}] 重复，不新增补卡。`
          : existing
            ? `与已有记录重复：${describe(existing)}。不覆盖已有原因。`
            : `与模板第${repeated!.row}行重复，跳过此行。`
      )
    }
  }
  const candidates = result.filter(/* 已通过基础检查的登记仍需与历史及本批核对重叠。 */ (r) => r.status === '通过')
  for (const r of candidates) {
    const n = r.note!
    for (const old of w.supplements.filter(
      /* 冲突比较限定同一人同一天，避免跨员工误报。 */
      (old) => old.employee === n.employee && old.date === n.date
    )) {
      try {
        validateSupplements([old, n], source.employees, binding.month)
      } catch (c) {
        r.errors.push(
          `与已有记录 ${describe(old)} 冲突：${c instanceof Error ? c.message : '时段冲突'}`
        )
      }
    }
  }
  for (let i = 0; i < candidates.length; i++)
    for (let j = i + 1; j < candidates.length; j++) {
      const a = candidates[i],
        b = candidates[j]
      if (
        a.note!.employee !== b.note!.employee ||
        a.note!.date !== b.note!.date
      )
        continue
      try {
        validateSupplements([a.note!, b.note!], source.employees, binding.month)
      } catch (c) {
        const error = c instanceof Error ? c.message : '时段冲突'
        a.errors.push(`与模板第${b.row}行 ${describe(b.note!)} 冲突：${error}`)
        b.errors.push(`与模板第${a.row}行 ${describe(a.note!)} 冲突：${error}`)
      }
    }
  for (const r of candidates) if (r.errors.length) r.status = '错误'
  const additions = result.filter(/* 模拟保存前排除重复和冲突行。 */ (r) => r.status === '通过').map(/* 抽取可以应用的补充登记参与整批复算。 */ (r) => r.note!)
  if (additions.length) {
    const nextDays = new Map(calculateWorkbench(source, binding.month, { ...w, supplements: [...w.supplements, ...additions] })
      .map(/* 将预演后的结果按工号及日期关联回模板。 */ (day) => [day.employee + '|' + day.date, day]))
    for (const row of result.filter(/* 仅对将会保存的行回填预演结果。 */ (r) => r.status === '通过')) {
      const day = nextDays.get(row.note!.employee + '|' + row.note!.date)!
      row.selectedPunches = day.sessions.map(/* 按班段连接本次预演采用的起止卡点。 */ s => s.selected.map(/* 保留缺卡提示，完整卡点显示实际时钟时间。 */ p => p ? showTime(p.seconds).replace(/:00$/, '') : '缺卡').join('—')).join(' / ')
      row.pending = day.pending
      row.resultText = day.pending ? day.issues.join('；') : `认可${hours(day.recognizedSeconds)}h`
      if (row.note!.type === '确认出勤' && !day.workingIntervals.length) {
        row.status = '错误'; row.errors.push('当天已排休，请先核对排休记录。')
      }
      row.effect += '；' + (day.issues.includes('半天天数待确认')
        ? '混合半天，天数待确认' : day.pending ? day.issues.join('；') : '对应核对已完成')
    }
  }
  return {
    rows: result,
    binding,
    rulesKey: key,
    stateKey: workspaceKey(originalWorkspace),
    metadata: expected,
  }
}
/* 识别预检过期和整批错误，仅按用户选定范围保存通过项。 */
export function applyBulk(
  preview: BulkPreview,
  w: AttendanceWorkspace,
  source: AttendanceSource,
  partial: boolean
): AttendanceWorkspace {
  if (preview.stateKey !== workspaceKey(w))
    throw Error('考勤数据或规则已变化，请重新选择模板并校验。')
  if (!partial && preview.rows.some(/* 存在错误时，默认整批拒绝。 */ (r) => r.status === '错误'))
    throw Error('存在错误，本次尚未保存。请先修正，或明确选择仅保存通过项。')
  w = normalizeLeaveWorkspace(w)
  let next = w
  for (const row of preview.rows.filter(/* 用户允许部分保存时仍只写入通过项。 */ (r) => r.status === '通过')) {
    if (row.note!.type === '确认出勤') attendanceConfirmation(source, preview.binding.month, next, row.note!.employee, row.note!.date, row.note!.reason, row.note!.id, row.note!)
    next = saveSupplement(
      next,
      row.note!,
      source.employees,
      preview.binding.month
    )
  }
  if (next === w) throw Error('没有可新增的通过记录。')
  return next
}
/* 导出错误及重复说明，并生成可再次导入的修正模板。 */
export function bulkErrorTables(preview: BulkPreview): ExportTable[] {
  const errors = preview.rows.filter(/* 仅错误行需要重新填写。 */ (r) => r.status === '错误'),
    details: Cell[][] = [
      ['Excel行号', '工号', '日期', '类型', '状态', '错误明细'],
      ...preview.rows
        .filter(/* 错误及重复行都进入原因清单。 */ (r) => r.status === '错误' || r.status === '重复')
        .map(/* 保留原 Excel 行号、工号、日期及错误原因。 */ (r) => [
          r.row,
          r.raw[0] ?? '',
          r.raw[2] ?? '',
          r.raw[5] ?? '',
          r.status,
          r.errors.join('；'),
        ]),
    ]
  return [
    {
      name: '错误明细',
      rows: details,
      columnWidths: [14, 16, 20, 18, 12, 100],
    },
    {
      name: '补充模板',
      template: templateLayout(),
      rows: [
        ...preview.metadata,
        bulkHeaders,
        ...errors.map(/* 修正表回填已经解析成功的日期时间，其他字段保留原录入值。 */ (r) => {
          const raw = [...r.raw]
          if (r.originalType) raw[5] = r.originalType
          if (r.note) {
            raw[2] = r.note.date
            raw[6] = r.note.start
            raw[7] = r.note.end
          }
          return raw
        }),
      ],
      ...templateColumns,
    },
  ]
}
