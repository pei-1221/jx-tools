import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import type { Cell } from './spreadsheet.ts'

export type ReportSection = { headerRoles?: string[]; titleRow?: number; headerRow: number; endRow: number; kinds: ('text' | 'hours' | 'days' | 'integer')[] }
export type ReportLayout = { kind: 'instructions' | 'calendar' | 'hours' | 'days'; columns: number; freezeColumns: number; sections: ReportSection[]; symbols?: Record<string, string> }
type Table = { name: string; rows: Cell[][]; columnWidths?: number[]; report?: ReportLayout }
/** 转义写入报表 XML 的文字。 */
const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
/** 把列位置转换为工作表列标。 */
const column = (n: number): string => n < 26 ? String.fromCharCode(65 + n) : column(Math.floor(n / 26) - 1) + column(n % 26)

/** Formats only explicitly marked, self-generated attendance exports. Never parses uploaded XLSX. */
/** 为已导出的报表应用布局和样式。 */
export function formatReports(bytes: Uint8Array, tables: Table[]): Uint8Array {
  if (!tables.some(/* 检查是否存在满足“report”的记录。 */ (t) => t.report)) return bytes
  const files = unzipSync(bytes)
  let xml = strFromU8(files['xl/styles.xml'])
  /** 追加所需的工作簿结构。 */
  const append = (tag: string, entries: string[]) => {
    const count = Number(new RegExp('<' + tag + ' count="(\\d+)"').exec(xml)![1])
    xml = xml.replace(new RegExp('<' + tag + ' count="\\d+"'), '<' + tag + ' count="' + (count + entries.length) + '"')
      .replace('</' + tag + '>', entries.join('') + '</' + tag + '>')
    return count
  }
  const font = append('fonts', ['<font><sz val="11"/><name val="微软雅黑"/><color rgb="FF243B53"/></font>',
    '<font><b/><sz val="11"/><name val="微软雅黑"/><color rgb="FFFFFFFF"/></font>',
    '<font><b/><sz val="14"/><name val="微软雅黑"/><color rgb="FFFFFFFF"/></font>',
    '<font><b/><sz val="11"/><name val="微软雅黑"/><color rgb="FF24456A"/></font>'])
  const colors = ['24456A', 'F3F7FC', 'DCEBFA', 'EEE8F8', 'E8F4EE', 'FCECEE', 'EFF1F4', 'E7F0FB', '7657A5', '327D80', 'FFF4CC', 'E4EFFF', 'E3F5F1', 'FFEBE3', 'F0F4FB']
  const fill = append('fills', colors.map(/* 根据色值生成工作表的纯色填充样式。 */ (c) => '<fill><patternFill patternType="solid"><fgColor rgb="FF' + c + '"/><bgColor indexed="64"/></patternFill></fill>'))
  const border = append('borders', ['<border>' + ['left', 'right', 'top', 'bottom'].map(/* 为指定方向生成带颜色的细边框。 */ (s) => '<' + s + ' style="thin"><color rgb="FFD8E2EE"/></' + s + '>').join('') + '<diagonal/></border>'])
  const formatId = Math.max(163, ...[...xml.matchAll(/numFmtId="(\d+)"/g)].map(/* 获取现有自定义数字格式的最大编号，避免新增样式发生碰撞。 */ (m) => Number(m[1]))) + 1
  const decimal = '<numFmt numFmtId="' + formatId + '" formatCode="0.0"/>'
  if (/<numFmts count="\d+"/.test(xml)) append('numFmts', [decimal])
  else xml = xml.replace('<fonts', '<numFmts count="1">' + decimal + '</numFmts><fonts')
  const firstStyle = Number(/<cellXfs count="(\d+)"/.exec(xml)![1])
  const styles: string[] = [], cache = new Map<string, number>()
  /** 选择或建立所需的单元格样式。 */
  const style = (role: string, numeric = 'text', shaded = false) => {
    const key = [role, numeric, shaded].join('|')
    if (cache.has(key)) return cache.get(key)!
    const bg = ({ title: 0, header: 0, total: 2, section: 2, leave: 3, normal: 4, warning: 5, rest: 6, business: 7, 'header-leave': 8, 'header-business': 9, 'header-tier1': 10, 'header-tier2': 11, 'header-tier3': 12, 'header-anomaly': 13, 'header-reference': 14 } as Record<string, number>)[role]
    const fillId = bg === undefined ? shaded ? fill + 1 : 0 : fill + bg
    const fontId = role === 'title' ? font + 2 : ['header-tier1', 'header-tier2', 'header-tier3', 'header-anomaly', 'header-reference'].includes(role) ? font + 3 : role.startsWith('header') ? font + 1 : ['total', 'section'].includes(role) ? font + 3 : font
    const numFmtId = numeric === 'hours' ? 2 : numeric === 'days' ? formatId : numeric === 'integer' ? 1 : 0
    const align = role.startsWith('header') ? 'center' : ['title', 'header', 'normal', 'warning', 'rest', 'business', 'leave'].includes(role) ? 'center' : numeric === 'text' ? 'left' : 'right'
    const id = firstStyle + styles.length
    styles.push('<xf numFmtId="' + numFmtId + '" fontId="' + fontId + '" fillId="' + fillId + '" borderId="' + border + '" xfId="0" applyAlignment="1" applyFont="1" applyFill="1" applyBorder="1" applyNumberFormat="1"><alignment horizontal="' + align + '" vertical="center" wrapText="' + (numeric === 'text' ? '1' : '0') + '"/></xf>')
    cache.set(key, id)
    return id
  }
  const names: string[] = []
  tables.forEach(/* 按工作表对应的布局配置设置报表样式和合并区域。 */ (table, index) => {
    const layout = table.report
    if (!layout) return
    const path = 'xl/worksheets/sheet' + (index + 1) + '.xml'
    let sheet = strFromU8(files[path])
    const headerRows = new Set(layout.sections.map(/* 转换 sections 中的每一项，取出headerRow。 */ (s) => s.headerRow))
    const sectionRows = new Set(layout.sections.map(/* 转换 sections 中的每一项，取出titleRow。 */ (s) => s.titleRow))
    sheet = sheet.replace(/<sheetViews>[\s\S]*?<\/sheetViews>/, '<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ' +
      (layout.freezeColumns ? 'xSplit="' + layout.freezeColumns + '" ' : '') + 'ySplit="3" topLeftCell="' + column(layout.freezeColumns) + '4" activePane="' + (layout.freezeColumns ? 'bottomRight' : 'bottomLeft') + '" state="frozen"/></sheetView></sheetViews>')
    sheet = sheet.replace(/<row r="(\d+)"([^>]*)>/g, /* 按行类型写入适合标题、正文和备注的高度。 */ (_, row: string, attrs: string) => {
      const n = Number(row), values = table.rows[n - 1] ?? []
      let ht = n === 1 ? 30 : headerRows.has(n) ? 34 : sectionRows.has(n) ? 25 : !values.length ? 8 : 21
      if (n > 3 && !headerRows.has(n) && layout.kind !== 'calendar') {
        const lines = Math.max(1, ...values.map(/* 转换 各项值 中的每一项，按typeof v等于“string”选择对应结果。 */ (v, c) => typeof v === 'string' ? Math.ceil(v.length / Math.max(8, table.columnWidths?.[c] ?? 19)) : 1))
        ht = Math.min(409, Math.max(ht, lines * 16 + 6))
        // Both short exception notes and the final full summary wrap Chinese text.
        for (const last of [table.rows[2]?.indexOf('说明') ?? -1, table.rows[2]?.indexOf('汇总说明') ?? -1]) {
          if (last < 0 || layout.kind === 'instructions') continue
          const width = Array.from(String(values[last] ?? '')).reduce(/* 估计含中文字符的显示宽度，供说明行换行使用。 */ (n, ch) => n + (ch.charCodeAt(0) > 255 ? 2 : 1), 0)
          const noteLines = Math.ceil(width / Math.max(8, (table.columnWidths?.[last] ?? 90) - 4))
          ht = Math.min(409, Math.max(ht, noteLines * 16 + 6))
        }
      }
      return '<row r="' + row + '"' + attrs.replace(/ (?:ht|customHeight)="[^"]*"/g, '') + ' ht="' + ht + '" customHeight="1">'
    })
    sheet = sheet.replace(/<c r="([A-Z]+)(\d+)"([^>]*)>/g, /* 按工作表列号和行号选择本单元格的数字、状态或表头样式。 */ (_, col: string, row: string, attrs: string) => {
      const r = Number(row), c = Array.from(col).reduce(/* 按 Excel 字母列名换算零起点的列索引。 */ (n, s) => n * 26 + s.charCodeAt(0) - 64, 0) - 1
      const section = layout.sections.find(/* 查找首个满足“r大于headerRow且r不大于endRow”的记录。 */ (s) => r > s.headerRow && r <= s.endRow)
      const value = table.rows[r - 1]?.[c]
      const numeric = typeof value === 'number' ? section?.kinds[c] ?? 'text' : 'text'
      let role = r === 1 ? 'title' : headerRows.has(r) ? 'header' : sectionRows.has(r) ? 'section' : table.rows[r - 1]?.[0] === '总计' ? 'total' : 'data'
      if (role === 'header' && layout.kind === 'days') {
        const heading = String(value ?? '')
        if (/休假|请假|年假|调休|病假|事假|其他假/.test(heading)) role = 'header-leave'
        if (/因公外出/.test(heading)) role = 'header-business'
      }
      const headerRole = layout.sections.find(/* 查找首个满足“headerRow等于r”的记录。 */ s => s.headerRow === r)?.headerRoles?.[c]
      if (role.startsWith('header') && headerRole) role = 'header-' + headerRole
      if (role === 'data' && layout.kind === 'calendar' && c >= 4 && layout.symbols) {
        const tokens = String(value ?? '').split('/').map(/* 拆分组合状态并去除待核对标记，以选择正确样式。 */ (s) => s.replace(/\*$/, ''))
        /** 检查单元格是否包含指定状态对应的显示符号。 */
        const contains = (keys: string[]) => keys.some(/* 检查是否存在满足“tokens包含layout.symbols![k]”的记录。 */ (k) => tokens.includes(layout.symbols![k]))
        role = contains(['缺卡', '迟到', '早退', '待核对', '旷工']) ? 'warning' : contains(['年假', '请假', '病假', '调休', '事假', '其他假']) ? 'leave' : contains(['外出']) ? 'business' : contains(['休息']) ? 'rest' : 'normal'
      }
      return '<c r="' + col + row + '"' + attrs.replace(/ s="\d+"/, '') + ' s="' + style(role, numeric, r % 2 === 0) + '">'
    })
    const merges = ['<mergeCell ref="A1:' + column(layout.columns - 1) + '1"/>', ...layout.sections.filter(/* 保留满足“titleRow”的记录。 */ (s) => s.titleRow).map(/* 为每个分区标题生成横跨报表宽度的合并范围。 */ (s) => '<mergeCell ref="A' + s.titleRow + ':' + column(layout.columns - 1) + s.titleRow + '"/>')]
    if (/<mergeCells count="\d+"/.test(sheet)) sheet = sheet.replace(/<mergeCells count="(\d+)"/, /* 增加合并区域的计数以匹配新增单元格范围。 */ (_, n: string) => '<mergeCells count="' + (Number(n) + merges.length) + '"').replace('</mergeCells>', merges.join('') + '</mergeCells>')
    else sheet = sheet.replace(/(<ignoredErrors>|<\/worksheet>)/, '<mergeCells count="' + merges.length + '">' + merges.join('') + '</mergeCells>$1')
    const printing = '<printOptions horizontalCentered="1"/><pageMargins left="0.25" right="0.25" top="0.4" bottom="0.4" header="0.2" footer="0.2"/><pageSetup paperSize="9" orientation="' + (layout.kind === 'instructions' ? 'portrait' : 'landscape') + '" fitToWidth="1" fitToHeight="0"/>'
    sheet = sheet.replace(/<pageMargins\b[^>]*\/>/g, '').replace(/(<ignoredErrors>|<\/worksheet>)/, printing + '$1')
    if (/<sheetPr\b/.test(sheet)) sheet = sheet.replace('</sheetPr>', '<pageSetUpPr fitToPage="1"/></sheetPr>')
    else sheet = sheet.replace(/(<worksheet\b[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>')
    files[path] = strToU8(sheet)
    const name = escape("'" + table.name.replace(/'/g, "''") + "'")
    names.push('<definedName name="_xlnm.Print_Titles" localSheetId="' + index + '">' + name + '!$1:$3</definedName>')
  })
  append('cellXfs', styles)
  files['xl/styles.xml'] = strToU8(xml)
  let workbook = strFromU8(files['xl/workbook.xml'])
  workbook = workbook.includes('</definedNames>') ? workbook.replace('</definedNames>', names.join('') + '</definedNames>')
    : workbook.replace(/(<calcPr\b|<\/workbook>)/, '<definedNames>' + names.join('') + '</definedNames>$1')
  files['xl/workbook.xml'] = strToU8(workbook)
  return zipSync(files)
}
