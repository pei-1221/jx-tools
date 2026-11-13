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
import { absenceTypes, attendanceLabel } from './attendance-workbench/types.ts'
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
export const workspaceKey = (w: AttendanceWorkspace) => JSON.stringify(w)
export async function bulkRulesKey(w: AttendanceWorkspace): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(JSON.stringify(w.rules))
  )
  return Array.from(new Uint8Array(bytes), (n) =>
    n.toString(16).padStart(2, '0')
  ).join('')
}
const text = (v: Cell | undefined) => String(v ?? '').trim()
const typeNames = [
  '确认出勤',
  '休息日确认',
  '补卡',
  ...absenceTypes,
  '加班',
] as Supplement['type'][]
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
    [],
  ]
}
export async function bulkTemplate(
  binding: BulkBinding,
  source: AttendanceSource,
  days: DayResult[],
  w: AttendanceWorkspace
): Promise<ExportTable[]> {
  const abnormal = days.filter(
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
    const employee = source.employees.find((e) => e.id === d.employee)!
    const sessions = d.sessions.filter(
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
          ...s.statuses.filter((x) => x === '迟到' || x === '早退'),
        ].join('；'),
        d.punches
          .map((p) => showTime(p.seconds) + ' [' + p.cell + ']')
          .join('；'),
        s.selected
          .map((p) =>
            p ? showTime(p.seconds) + ' [' + p.cell + ']' : '未取卡'
          )
          .join(' / '),
      ])
    }
  }
  const info = metadata(binding, await bulkRulesKey(w))
  const targets = abnormal.map(
    (d) =>
      [
        d.employee,
        source.employees.find((e) => e.id === d.employee)!.name,
        d.date,
        d.issues.join('；') || d.statuses.map(attendanceLabel).join('／'),
        d.punches.map((p) => showTime(p.seconds)).join(' '),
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
      columnWidths: [16, 18, 16, 48, 50, 18, 16, 16, 55],
    },
    {
      name: '填写示范',
      rows: [
        ['类型', '开始时间', '结束时间', '填写示例'],
        ['确认出勤', w.rules.points[0].scheduled, w.rules.points[3].scheduled, '休息日确实上班：填写确认范围，按已有打卡计算；缺卡仍待核对'],
        ['确认休息', w.rules.points[0].scheduled, w.rules.points[3].scheduled, '按班次范围确认休息'],
        ['补卡', w.rules.points[0].scheduled, w.rules.points[0].scheduled, '单个时间点，两列相同'],
        ['年假', w.rules.points[0].scheduled, w.rules.mode === 'four' ? w.rules.points[1].scheduled : w.rules.points[3].scheduled, '按已批准的请假时间填写'],
        ['因公外出', w.rules.points[0].scheduled, w.rules.points[3].scheduled, '按核实的外出时间填写'],
        ['说明', '', '', '仅供参考，不参与导入；混合半天保留小时，天数待确认。'],
      ],
      columnWidths: [18, 16, 16, 65],
    },
  ]
}
function templateLayout() {
  return { headerRow: 10, referenceColumns: 5, entryRows: 2010,
    typeColumn: 'F', types: typeNames.map(attendanceLabel) }
}
function sameFact(a: Supplement, b: Supplement) {
  return (
    a.employee === b.employee &&
    a.date === b.date &&
    a.type === b.type &&
    seconds(a.start) === seconds(b.start) &&
    seconds(a.end) === seconds(b.end)
  )
}
function describe(n: Supplement) {
  return `${attendanceLabel(n.type)} ${n.start}—${n.end}`
}
export async function inspectBulk(
  bytes: Uint8Array,
  name: string,
  binding: BulkBinding,
  source: AttendanceSource,
  w: AttendanceWorkspace
): Promise<BulkPreview> {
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
  const headers = legacy ? bulkHeaders.filter((_, i) => i !== 3 && i !== 4) : bulkHeaders
  const positions = legacy ? [0, 1, 2, 3, 4, 5, 6] : [0, 1, 2, 5, 6, 7, 8]
  const columnLetter = (column: number) => String.fromCharCode(65 + column)
  const baseline = new Map(calculateWorkbench(source, binding.month, w).map((day) => [day.employee + '|' + day.date, day]))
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
  if (!headers.every((h, i) => text(rows[9]?.[i]) === h))
    throw Error('模板列名或位置已变更，请保留第10行的原始列名。')
  if (
    rows.slice(10).filter((row) => positions.slice(3).some((col) => text(row[col])))
      .length > 2000
  )
    throw Error('单次最多2000条补充记录，请拆分模板。')
  const employees = new Map(source.employees.map((e) => [e.id, e]))
  const result: BulkRow[] = rows.slice(10).map((cells, i) => {
    const raw = positions.map((col) => cells[col])
    const day = baseline.get(text(raw[0]) + '|' + text(raw[2]))
    const currentProblem = day?.issues.join('；') || day?.statuses.map(attendanceLabel).join('／') || ''
    const display: Cell[] = [raw[0] ?? '', raw[1] ?? '', raw[2] ?? '', currentProblem,
      day?.punches.map((p) => showTime(p.seconds)).join(' ') ?? '', ...raw.slice(3)]
    const row = i + 11,
      item: BulkRow = { row, raw: display, status: '通过', errors: [], currentProblem }
    for (const col of [2, 4, 5]) {
      try {
        if (text(raw[col]))
          item.raw[col < 3 ? col : col + 2] =
            col === 2
              ? dateText(raw[col], !!book.Workbook?.WBProps?.date1904)
              : timeText(raw[col])
      } catch {
        /* Keep invalid input visible for correction. */
      }
    }
    if (raw.slice(3, 7).every((v) => !text(v))) {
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
      const type = (
        text(raw[3]) === '因公外出' ? '外出' : text(raw[3]) === '确认休息' ? '休息日确认' : text(raw[3])
      ) as Supplement['type']
      if (!typeNames.includes(type))
        throw Error('补充类型无效，请按模板列出的类型填写。')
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
        ...(!legacy ? { confirmSchedule: true as const } : {}),
      }
      validateSupplements([note], source.employees, binding.month)
      validateScheduleRecord(w, note)
      item.note = note
      item.effect = scheduleChangeText(w, isRestDate(note.date, w.rules), note)
    } catch (c) {
      item.status = '错误'
      item.errors.push(c instanceof Error ? c.message : '无法读取该行。')
    }
    return item
  })
  const valid = result.filter((r) => r.note && r.status === '通过')
  for (let i = 0; i < valid.length; i++) {
    const r = valid[i],
      note = r.note!
    const existing = w.supplements.find((n) => sameFact(n, note))
    const repeated = valid
      .slice(0, i)
      .find((other) => sameFact(other.note!, note))
    const original =
      note.type === '补卡'
        ? source.punches.find(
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
  const candidates = result.filter((r) => r.status === '通过')
  for (const r of candidates) {
    const n = r.note!
    for (const old of w.supplements.filter(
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
  const additions = result.filter((r) => r.status === '通过').map((r) => r.note!)
  if (additions.length) {
    const nextDays = new Map(calculateWorkbench(source, binding.month, { ...w, supplements: [...w.supplements, ...additions] })
      .map((day) => [day.employee + '|' + day.date, day]))
    for (const row of result.filter((r) => r.status === '通过')) {
      const day = nextDays.get(row.note!.employee + '|' + row.note!.date)!
      row.selectedPunches = day.sessions.map(s => s.selected.map(p => p ? showTime(p.seconds).replace(/:00$/, '') : '缺卡').join('—')).join(' / ')
      row.pending = day.pending
      row.resultText = day.pending ? day.issues.join('；') : `认可${hours(day.recognizedSeconds)}h`
      if (row.note!.type === '确认出勤' && !day.workingIntervals.length) {
        row.status = '错误'; row.errors.push('当天已确认休息，请先核对休息记录。')
      }
      row.effect += '；' + (day.issues.includes('半天天数待确认')
        ? '混合半天，天数待确认' : day.pending ? day.issues.join('；') : '对应核对已完成')
    }
  }
  return {
    rows: result,
    binding,
    rulesKey: key,
    stateKey: workspaceKey(w),
    metadata: expected,
  }
}
export function applyBulk(
  preview: BulkPreview,
  w: AttendanceWorkspace,
  source: AttendanceSource,
  partial: boolean
): AttendanceWorkspace {
  if (preview.stateKey !== workspaceKey(w))
    throw Error('考勤数据或规则已变化，请重新选择模板并校验。')
  if (!partial && preview.rows.some((r) => r.status === '错误'))
    throw Error('存在错误，本次尚未保存。请先修正，或明确选择仅保存通过项。')
  let next = w
  for (const row of preview.rows.filter((r) => r.status === '通过')) {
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
export function bulkErrorTables(preview: BulkPreview): ExportTable[] {
  const errors = preview.rows.filter((r) => r.status === '错误'),
    details: Cell[][] = [
      ['Excel行号', '工号', '日期', '类型', '状态', '错误明细'],
      ...preview.rows
        .filter((r) => r.status === '错误' || r.status === '重复')
        .map((r) => [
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
        ...errors.map((r) => {
          const raw = [...r.raw]
          if (r.note) {
            raw[2] = r.note.date
            raw[6] = r.note.start
            raw[7] = r.note.end
          }
          return raw
        }),
      ],
      columnWidths: [16, 18, 16, 48, 50, 18, 16, 16, 55],
    },
  ]
}
