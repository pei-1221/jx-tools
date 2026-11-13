import { formatReports } from './xlsx-report.ts'
import type { ReportLayout } from './xlsx-report.ts'
import { formatTemplates } from './xlsx-template.ts'
import type { TemplateLayout } from './xlsx-template.ts'
import { read, SSF, utils, write } from 'xlsx'
import type { WorkBook } from 'xlsx'
import { checkFileSize, checkTableShape, limits } from './resource-limits.ts'
import { checkZipBudget } from './zip-budget.ts'

export type Cell = string | number | boolean | null

export function importWorkbook(
  bytes: Uint8Array,
  name: string,
  dateDisplaySheet?: string
): WorkBook {
  const extension = name.toLowerCase().split('.').at(-1)
  checkFileSize(bytes.length)

  if (extension === 'csv') {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    if (text.includes('\0')) throw new Error('CSV 包含无效字符。')
    return validateWorkbook(read(text, { type: 'string', raw: true, FS: ',' }))
  }

  const xlsx = extension === 'xlsx' && bytes[0] === 0x50 && bytes[1] === 0x4b
  const xls =
    extension === 'xls' &&
    [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every((value, index) => bytes[index] === value)
  if (!xlsx && !xls) throw new Error('请选择有效的 CSV、XLSX 或 XLS 文件。')
  if (xlsx) checkZipBudget(bytes)
  return validateWorkbook(read(Uint8Array.from(bytes), {
    type: 'array',
    ...(dateDisplaySheet !== undefined && {
      cellNF: true,
      sheets: dateDisplaySheet,
      dateNF: 'yyyy/m/d',
      bookFiles: xlsx,
    }),
  }))
}

function validateWorkbook(workbook: WorkBook): WorkBook {
  if (workbook.SheetNames.length > limits.sheets) throw new Error('工作表数量超过 13 张上限。')
  let cells = 0
  for (const name of workbook.SheetNames) {
    const sheet = workbook.Sheets[name]
    if (!sheet) continue
    if (sheet['!ref']) {
      if (!/^[A-Z]+[1-9]\d*(?::[A-Z]+[1-9]\d*)?$/.test(sheet['!ref'])) throw new Error('工作表范围无效。')
      const range = utils.decode_range(sheet['!ref'])
      cells += checkTableShape(range.e.r + 1, range.e.c + 1, name)
      if (cells > limits.cells) throw new Error('文件工作表范围合计超过 200 万单元格上限。')
    }
    for (const address of Object.keys(sheet)) {
      if (address.startsWith('!')) continue
      const value: unknown = sheet[address]?.v
      if (typeof value === 'string' && value.length > limits.textLength)
        throw new Error(`工作表「${name}」${address} 文本超过 32,767 字符上限。`)
    }
  }
  return workbook
}

export function readWorksheet(workbook: WorkBook, name: string): Cell[][] {
  const sheet = workbook.Sheets[name]
  if (!sheet) throw new Error('找不到该工作表。')
  return utils.sheet_to_json<Cell[]>(sheet, { header: 1, raw: true, defval: null, blankrows: true })
}

type DateDisplay = { value: number; text: string }

function hasCalendarDate(format: string): boolean {
  if (!SSF.is_date(format)) return false
  // Ignore literals, escaped characters and locale markers. m without h/s is a month.
  const elapsedTime = /\[(?:h+|m+|s+)\]/i
  const tokens = format.replace(/"[^"]*"|[\\_*].|\[[^\]]*\]/g, '')
  return (
    /[dyge]/i.test(tokens) ||
    (/m/i.test(tokens) && !/[hs]/i.test(tokens) && !elapsedTime.test(format))
  )
}

export type DateDisplayLookup = (
  sourceRow: number,
  column: number,
  cell: Cell | undefined
) => string | undefined

// SheetJS collapses some localized built-ins into the US short-date format.
// Recover the original XLSX style ID for the Chinese long date used by WPS.
function chineseDateCells(workbook: WorkBook, sheetName: string): Set<string> {
  const metadata = workbook as WorkBook & {
    Directory?: { workbooks: string[] }
    Styles?: { CellXf: { numFmtId: number }[]; NumberFmt?: string[] }
    files?: Record<string, { content?: Uint8Array }>
  }
  const formats = metadata.Styles?.CellXf
  const workbookPath = metadata.Directory?.workbooks?.[0]?.replace(/^\//, '')
  const sheets = workbook.Workbook?.Sheets as { name?: string; id?: string }[] | undefined
  const relationshipId = sheets?.find((entry) => entry.name === sheetName)?.id
  const dates = new Set<string>()
  if (
    !formats?.some(({ numFmtId }) => numFmtId === 31) ||
    metadata.Styles?.NumberFmt?.[31] ||
    !workbookPath ||
    !relationshipId
  ) {
    return dates
  }

  const decoder = new TextDecoder()
  const readXml = (path: string) => {
    const bytes = metadata.files?.[path]?.content
    return bytes ? decoder.decode(bytes) : ''
  }
  const attribute = (tag: string, name: string) =>
    tag.match(new RegExp('\\s' + name + '\\s*=\\s*(["\x27])(.*?)\\1'))?.[2]
  const slash = workbookPath.lastIndexOf('/')
  const directory = workbookPath.slice(0, slash + 1)
  const relationships = readXml(directory + '_rels/' + workbookPath.slice(slash + 1) + '.rels')
  const relationship = [...relationships.matchAll(/<(?:[\w.-]+:)?Relationship\b[^>]*>/g)]
    .find(([tag]) => attribute(tag, 'Id') === relationshipId)?.[0]
  const target = relationship && attribute(relationship, 'Target')
  if (!target || attribute(relationship, 'TargetMode') === 'External') return dates
  const base = 'https://workbook.invalid/' + directory
  if (!URL.canParse(target, base)) return dates
  const path = new URL(target, base).pathname.slice(1)
  for (const [tag] of readXml(path).matchAll(/<(?:[\w.-]+:)?c\b[^>]*>/g)) {
    const address = attribute(tag, 'r')
    const style = attribute(tag, 's')
    if (address && style !== undefined && formats[Number(style)]?.numFmtId === 31)
      dates.add(address)
  }
  return dates
}

/** Presentation lookup only. The numeric worksheet rows remain the calculation input. */
export function worksheetDateEntries(
  bytes: Uint8Array,
  name: string,
  sheetName: string
): Map<number, Map<number, DateDisplay>> | undefined {
  if (!/\.xlsx?$/i.test(name)) return undefined

  let workbook
  try {
    workbook = importWorkbook(bytes, name, sheetName)
  } catch {
    // A restored project can still use its saved rows if source formatting is unavailable.
    return undefined
  }
  const sheet = workbook.Sheets[sheetName]
  if (!sheet?.['!ref']) return undefined

  const localized = chineseDateCells(workbook, sheetName)
  const dates = new Map<number, Map<number, DateDisplay>>()
  const start = utils.decode_range(sheet['!ref']).s
  const formats = new Map<string, boolean>()
  for (const address in sheet) {
    if (address.startsWith('!')) continue
    const cell = sheet[address]
    if (cell.t !== 'n' || typeof cell.v !== 'number') continue
    const chineseDate = localized.has(address)
    const format = chineseDate ? 'yyyy"年"m"月"d"日"' : cell.z
    if (!format) continue
    const isDate = formats.get(format) ?? hasCalendarDate(format)
    formats.set(format, isDate)
    if (!isDate) continue
    const text = chineseDate
      ? SSF.format(format, cell.v, { date1904: !!workbook.Workbook?.WBProps?.date1904 })
      : cell.w
    if (!text) continue
    const position = utils.decode_cell(address)
    // Source row numbers start at the first imported row, including its header.
    const row = position.r - start.r + 1
    const column = position.c - start.c
    if (row < 2 || column < 0) continue
    const rows = dates.get(column) ?? new Map<number, DateDisplay>()
    rows.set(row, { value: cell.v, text })
    dates.set(column, rows)
  }
  return dates
}

export function worksheetDateDisplay(bytes: Uint8Array, name: string, sheetName: string): DateDisplayLookup | undefined {
  const dates = worksheetDateEntries(bytes, name, sheetName)
  if (!dates) return undefined
  return (sourceRow, column, cell) => {
    const display = dates.get(column)?.get(sourceRow)
    return display && display.value === cell ? display.text : undefined
  }
}

export type TableFormat = 'xlsx' | 'csv'

function formulaLikeText(value: string): boolean {
  const trimmed = value.trimStart()
  const prefix = value.slice(0, value.length - trimmed.length)
  return Array.from(prefix).some(char => char.charCodeAt(0) < 32) ||
    trimmed.charCodeAt(0) < 32 || /^[=+\-@＝＋－＠]/u.test(trimmed)
}

export function exportWorksheet(
  rows: Cell[][],
  name: string,
  format: TableFormat = 'xlsx'
): Uint8Array {
  if (format === 'csv') {
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const value = rows[r][c]
        if (typeof value === 'string' && formulaLikeText(value))
          throw new Error(`CSV 第 ${r + 1} 行、第 ${c + 1} 列包含公式型文本，请改用 XLSX 导出以保留原值。`)
      }
    }
    return new TextEncoder().encode('\uFEFF' + utils.sheet_to_csv(utils.aoa_to_sheet(rows)))
  }
  const workbook = utils.book_new()
  utils.book_append_sheet(workbook, utils.aoa_to_sheet(rows), name)
  return new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
}

/** Shared XLSX writer: literal string cells, no formulas generated from user values. */
export type ExportTable = {
  name: string
  rows: Cell[][]
  columnWidths?: number[]
  template?: TemplateLayout
  report?: ReportLayout
  merges?: { s: { r: number; c: number }; e: { r: number; c: number } }[]
}
export function exportTables(tables: ExportTable[]): Uint8Array {
  const workbook = utils.book_new()
  for (const table of tables) {
    const sheet = utils.aoa_to_sheet(table.rows)
    sheet['!cols'] = table.columnWidths ? table.columnWidths.map(wch => ({ wch })) : (table.rows[0] ?? []).map((_, i) => ({ wch: i < 3 ? 16 : 12 }))
    if (table.merges) sheet['!merges'] = table.merges
    if (table.report && table.report.kind !== 'instructions') sheet['!autofilter'] = { ref: utils.encode_range({ s: { r: 2, c: 0 }, e: { r: table.report.sections[0].endRow - (table.rows[table.report.sections[0].endRow - 1]?.[0] === '总计' ? 2 : 1), c: table.report.columns - 1 } }) }
    utils.book_append_sheet(workbook, sheet, table.name)
  }
  const bytes = new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
  return formatTemplates(formatReports(bytes, tables), tables.map((table) => table.template))
}
