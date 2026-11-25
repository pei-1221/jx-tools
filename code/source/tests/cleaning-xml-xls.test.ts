import assert from 'node:assert/strict'
import test from 'node:test'
import { importWorkbook, readWorksheet, exportWorksheet } from '../src/domain/spreadsheet.ts'
import { createProject, migrateProject, versionById } from '../src/domain/project.ts'
import { selectSheetHeader } from '../src/cleaning/sheet-header.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'

const ns = 'urn:schemas-microsoft-com:office:spreadsheet'
const xml = `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="${ns}" xmlns:ss="${ns}"><Worksheet ss:Name="明细"><Table>
<Row><Cell><Data ss:Type="String">虚构账务流水</Data></Cell></Row>
<Row><Cell><Data ss:Type="String">示例账期</Data></Cell></Row>
<Row><Cell><Data ss:Type="String">交易号</Data></Cell><Cell><Data ss:Type="String">金额</Data></Cell></Row>
<Row><Cell><Data ss:Type="String">0001234567890123456789</Data></Cell><Cell><Data ss:Type="String">10.20</Data></Cell></Row>
<Row><Cell><Data ss:Type="String">结算</Data></Cell><Cell><Data ss:Type="Number">-0.35</Data></Cell></Row>
</Table></Worksheet></Workbook>`
const encode = /* 将测试工作表文本编码为文件字节。 */ (text: string) => new TextEncoder().encode(text)

void test('XML 账单可直接导入、选择第三行表头，恢复与导出保留原始字段类型', /* 验证XML 账单可直接导入、选择第三行表头，恢复与导出保留原始字段类型。 */ async () => {
  const raw = createProject(encode(xml), '虚构账单.XLS', 'cleaning')
  const project = selectSheetHeader(raw, raw.versions[0], 2)
  const saved = migrateProject(await unpackProject(await packProject(project)))
  const data = versionById(saved, saved.modules.cleaning.inputId)
  assert.deepEqual(data.sourceRows, [4, 5])
  const book = importWorkbook(exportWorksheet(data.rows, '明细'), '清洗结果.xlsx')
  assert.deepEqual(readWorksheet(book, '明细'), [
    ['交易号', '金额'], ['0001234567890123456789', '10.20'], ['结算', -0.35],
  ])
})

void test('XML XLS 支持 UTF-8 和 UTF-16 字节序标记', /* 验证XML XLS 支持 UTF-8 和 UTF-16 字节序标记。 */ () => {
  const le = Buffer.from('\ufeff' + xml, 'utf16le')
  for (const bytes of [encode('\ufeff' + xml), le, Buffer.from(le).swap16()]) {
    const workbook = importWorkbook(bytes, '示例.xls', '明细')
    assert.equal(workbook.Sheets['明细'].A4.v, '0001234567890123456789')
  }
})

void test('改名的网页、无效命名空间、截断文档和超限列声明不能作为 Excel XML 导入', /* 验证改名的网页、无效命名空间、截断文档和超限列声明不能作为 Excel XML 导入。 */ () => {
  for (const text of ['<html><table></table></html>', xml.replace('xmlns="' + ns, 'xmlns="other'),
    xml.replace('</Workbook>', ''), xml.replace('<Table>', '<Table><Column ss:Span="300"/>')]) {
    assert.throws(/* 验证不支持的电子表格内容被拒绝。 */ () => importWorkbook(encode(text), '示例.xls'), /有效|上限/)
  }
})
