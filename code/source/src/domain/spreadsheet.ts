import { formatReports } from './xlsx-report.ts'
import type { ReportLayout } from './xlsx-report.ts'
import { formatTemplates } from './xlsx-template.ts'
import type { TemplateLayout } from './xlsx-template.ts'
import { read, SSF, utils, write } from 'xlsx'
import type { WorkBook } from 'xlsx'
import { checkFileSize, checkTableShape, limits } from './resource-limits.ts'
import { checkZipBudget } from './zip-budget.ts'

const shortDateFormat = 'yyyy/m/d'

export type Cell = string | number | boolean | null

/** 从工作簿根元素和命名空间识别 Excel 2003 XML，避免把改名的网页或文本当成 XLS。 */
function readXmlSpreadsheet(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  let xml: string
  try {
    xml = new TextDecoder(encoding, { fatal: true }).decode(bytes).trimStart()
  } catch {
    throw new Error('请选择有效的 CSV、XLSX 或 XLS 文件。')
  }
  let opening = xml
  while (opening.startsWith('<?') || opening.startsWith('<!--')) {
    const terminator = opening.startsWith('<?') ? '?>' : '-->'
    const end = opening.indexOf(terminator)
    if (end < 0) break
    opening = opening.slice(end + terminator.length).trimStart()
  }
  const root = /^<(?:(\w+):)?Workbook(?=\s)([^<>]*)>/.exec(opening)
  const namespace = root?.[1] ? 'xmlns:' + root[1] : 'xmlns'
  const attributes = root?.[2].matchAll(/\s+([^\s=]+)\s*=\s*(["'])(.*?)\2/gs)
  if (!attributes || !Array.from(attributes).some(/* 核实电子表格的 XML 命名空间。 */ ([, name, , value]) =>
    name === namespace && value === 'urn:schemas-microsoft-com:office:spreadsheet') ||
    /<!(?:DOCTYPE|ENTITY)\b/i.test(xml) || !xml.trimEnd().endsWith('</' + (root?.[1] ? root[1] + ':' : '') + 'Workbook>'))
    throw new Error('请选择有效的 CSV、XLSX 或 XLS 文件。')

  // SheetJS 会先展开列样式，再返回工作表；提前限制声明的列数。
  let columns = 0
  for (const tag of xml.matchAll(/<(?:\w+:)?(Table|Column)\b([^<>]*)>/g)) {
    if (tag[1] === 'Table') { columns = 0; continue }
    const attrs = tag[2]
    const start = attrs.match(/\s(?:\w+:)?Index\s*=\s*["']([^"']+)["']/)?.[1]
    const span = attrs.match(/\s(?:\w+:)?Span\s*=\s*["']([^"']+)["']/)?.[1]
    const first = start === undefined ? columns + 1 : Number(start)
    columns = first + Number(span ?? 0)
    if (!Number.isSafeInteger(first) || first < 1 || !Number.isSafeInteger(columns) || columns > limits.columns ||
        (span !== undefined && !/^\d+$/.test(span)))
      throw new Error('工作表列范围无效或超过 256 列上限。')
  }
  return xml
}

/** 校验文件大小与实际格式，再在本地解析 CSV、XLS 或 XLSX；ZIP 载入前还须通过解压预算检查。 */
export function importWorkbook(
  bytes: Uint8Array,
  name: string,
  dateDisplaySheet?: string | true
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
    [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1].every(/* 检查每项是否满足“bytes[index]等于值”的记录。 */ (value, index) => bytes[index] === value)
  const xml = extension === 'xls' && !xls ? readXmlSpreadsheet(bytes) : undefined
  if (!xlsx && !xls && !xml) throw new Error('请选择有效的 CSV、XLSX 或 XLS 文件。')
  if (xlsx) checkZipBudget(bytes)
  return validateWorkbook(read(xml ?? Uint8Array.from(bytes), {
    type: xml ? 'string' : 'array',
    ...(dateDisplaySheet !== undefined && {
      cellNF: true,
      ...(typeof dateDisplaySheet === 'string' && {sheets:dateDisplaySheet}),
      dateNF: shortDateFormat,
      bookFiles: xlsx,
    }),
  }))
}

/** 逐表检查行列、文本和累计单元格预算，超限时中止整个工作簿导入。 */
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

/** 保留空行、空值和原始单元格类型读取所选工作表，表名无效时中止。 */
export function readWorksheet(workbook: WorkBook, name: string, preserveSerials = false): Cell[][] {
  const sheet = workbook.Sheets[name]
  if (!sheet) throw new Error('找不到该工作表。')
  const rows = utils.sheet_to_json<Cell[]>(sheet, { header: 1, raw: true, defval: null, blankrows: true })
  if (preserveSerials && sheet['!ref']) {
    const start = utils.decode_range(sheet['!ref']).s
    // SheetJS 在读取带日期格式的数字时会生成 Date，保留原数值供排序、计算和导出。
    for (const [r, row] of rows.entries()) {
      for (const [c, value] of row.entries()) {
        if (typeof value === 'object' && value !== null) {
          const original = sheet[utils.encode_cell({ r: start.r + r, c: start.c + c })]
          if (original?.t === 'n') row[c] = original.v
        }
      }
    }
  }
  return rows
}

type DateDisplay = { value: number; text: string; format:string }
export type ExportDates = { date1904:boolean; cells:[number,number,string,string][] }

export type DateDisplayLookup = (
  sourceRow: number,
  column: number,
  cell: Cell | undefined
) => string | undefined

// SheetJS collapses some localized built-ins into the US short-date format.
// Recover the original XLSX style ID for the Chinese long date used by WPS.
/** 找出需要还原中文日期显示的单元格。 */
function chineseDateCells(workbook: WorkBook, sheetName: string): Set<string> {
  const metadata = workbook as WorkBook & {
    Directory?: { workbooks: string[] }
    Styles?: { CellXf: { numFmtId: number }[]; NumberFmt?: string[] }
    files?: Record<string, { content?: Uint8Array }>
  }
  const formats = metadata.Styles?.CellXf
  const workbookPath = metadata.Directory?.workbooks?.[0]?.replace(/^\//, '')
  const sheets = workbook.Workbook?.Sheets as { name?: string; id?: string }[] | undefined
  const relationshipId = sheets?.find(/* 查找首个满足“名称等于工作表名称”的记录。 */ (entry) => entry.name === sheetName)?.id
  const dates = new Set<string>()
  if (
    !formats?.some(/* 检查是否存在满足“numFmtId等于31”的记录。 */ ({ numFmtId }) => numFmtId === 31) ||
    metadata.Styles?.NumberFmt?.[31] ||
    !workbookPath ||
    !relationshipId
  ) {
    return dates
  }

  const decoder = new TextDecoder()
  /** 读取工作簿内部 XML 内容。 */
  const readXml = (path: string) => {
    const bytes = metadata.files?.[path]?.content
    return bytes ? decoder.decode(bytes) : ''
  }
  /** 取得指定 XML 属性。 */
  const attribute = (tag: string, name: string) =>
    tag.match(new RegExp('\\s' + name + '\\s*=\\s*(["\x27])(.*?)\\1'))?.[2]
  const slash = workbookPath.lastIndexOf('/')
  const directory = workbookPath.slice(0, slash + 1)
  const relationships = readXml(directory + '_rels/' + workbookPath.slice(slash + 1) + '.rels')
  const relationship = [...relationships.matchAll(/<(?:[\w.-]+:)?Relationship\b[^>]*>/g)]
    .find(/* 查找首个满足“attribute(tag, 'Id')等于relationshipId”的记录。 */ ([tag]) => attribute(tag, 'Id') === relationshipId)?.[0]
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
/** 按单元格格式索引日期、时刻和累计时长，保留用于计算的原始数值。 */
export function worksheetDateEntries(
  bytes: Uint8Array,
  name: string,
  sheetName: string
) {
  if (!/\.xlsx?$/i.test(name)) return undefined

  let workbook
  try {
    workbook = importWorkbook(bytes, name, sheetName)
  } catch {
    // A restored project can still use its saved rows if source formatting is unavailable.
    return undefined
  }
  return workbookDateEntries(workbook,sheetName)
}

/** 从已解析的工作簿取出日期格式，跨文件追加时所有工作表共用一次解析。 */
export function workbookDateEntries(workbook: WorkBook, sheetName: string) {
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
    const isDate = formats.get(format) ?? SSF.is_date(format)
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
    rows.set(row, { value: cell.v, text, format })
    dates.set(column, rows)
  }
  return { dates, origin:start }
}

/** 还原指定工作表的日期显示信息。 */
export function worksheetDateDisplay(bytes: Uint8Array, name: string, sheetName: string): DateDisplayLookup | undefined {
  const dates = worksheetDateEntries(bytes, name, sheetName)?.dates
  if (!dates) return undefined
  return /* 返回可按原始行列查询日期显示值的读取函数。 */ (sourceRow, column, cell) => {
    const display = dates.get(column)?.get(sourceRow)
    return display && display.value === cell ? display.text : undefined
  }
}

export type TableFormat = 'xlsx' | 'csv'

/** 识别可能被表格软件解释为公式的文本。 */
function formulaLikeText(value: string): boolean {
  const trimmed = value.trimStart()
  const prefix = value.slice(0, value.length - trimmed.length)
  return Array.from(prefix).some(/* 检测普通可见前缀之前的控制字符，以识别需按文本导出的内容。 */ char => char.charCodeAt(0) < 32) ||
    trimmed.charCodeAt(0) < 32 || /^[=+\-@＝＋－＠]/u.test(trimmed)
}

/** 将二维数据导出为单个工作表。 */
export function exportWorksheet(
  rows: Cell[][],
  name: string,
  format: TableFormat = 'xlsx',
  dates?: ExportDates,
  widths?: number[]
): Uint8Array {
  const sheet=utils.aoa_to_sheet(rows)
  for (const [row,col,pattern,text] of dates?.cells??[]) {
    const cell=sheet[utils.encode_cell({r:row,c:col})]
    if (cell?.t !== 'n') continue
    // 内置短日期随地区变化；导出时写明预览采用的年月日顺序。
    cell.z = pattern === 'm/d/yy' && /^\d{4}\/\d{1,2}\/\d{1,2}$/.test(text)
      ? shortDateFormat
      : pattern
    cell.w = text
  }
  if (format === 'csv') {
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const value = rows[r][c]
        if (typeof value === 'string' && formulaLikeText(value))
          throw new Error(`CSV 第 ${r + 1} 行、第 ${c + 1} 列包含公式型文本，请改用 XLSX 导出以保留原值。`)
      }
    }
    return new TextEncoder().encode('\uFEFF' + utils.sheet_to_csv(sheet))
  }
  const workbook = utils.book_new()
  if (widths) sheet['!cols'] = widths.map(wpx => ({ wpx }))
  if(dates?.date1904)workbook.Workbook={WBProps:{date1904:true}}
  utils.book_append_sheet(workbook, sheet, name)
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
/** 将多个工作表整理为可下载的工作簿。 */
export function exportTables(tables: ExportTable[]): Uint8Array {
  const workbook = utils.book_new()
  for (const table of tables) {
    const sheet = utils.aoa_to_sheet(table.rows)
    sheet['!cols'] = table.columnWidths ? table.columnWidths.map(/* 转换 columnWidths 中的每一项，组装包含wch的记录。 */ wch => ({ wch })) : (table.rows[0] ?? []).map(/* 未提供列宽时给身份字段和普通指标设置默认宽度。 */ (_, i) => ({ wch: i < 3 ? 16 : 12 }))
    if (table.merges) sheet['!merges'] = table.merges
    if (table.report && table.report.kind !== 'instructions') sheet['!autofilter'] = { ref: utils.encode_range({ s: { r: 2, c: 0 }, e: { r: table.report.sections[0].endRow - (table.rows[table.report.sections[0].endRow - 1]?.[0] === '总计' ? 2 : 1), c: table.report.columns - 1 } }) }
    utils.book_append_sheet(workbook, sheet, table.name)
  }
  const bytes = new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer)
  return formatTemplates(formatReports(bytes, tables), tables.map(/* 转换 tables 中的每一项，取出template。 */ (table) => table.template))
}
