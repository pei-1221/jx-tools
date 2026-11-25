import assert from 'node:assert/strict'
import test from 'node:test'
import { read } from 'xlsx'
import { createProject, migrateProject, resultVersion, versionById } from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'
import { selectSheetHeader } from '../src/cleaning/sheet-header.ts'
import { queryHistory, replayQuery, type Query } from '../src/cleaning/table-query.ts'
import { columnTotal } from '../src/cleaning/table-totals.ts'

/** 用虚构账单串起去尾注、筛选、合计、恢复和导出，核对金额和长编号。 */
void test('账单清洗全流程在恢复后导出相同明细，保留交易号前导零', /* 验证账单清洗全流程在恢复后导出相同明细，保留交易号前导零。 */ async () => {
  const rows = [
    ['示例账单'], ['示例账期'], ['交易号','账务类型','收入'],
    ['00000000001234567891','收款','10.10'],
    ['00000000001234567892','退款','-2.00'],
    ['00000000001234567893','收款','20.20'],
    ['账单结束'],
  ]
  const raw = createProject(exportWorksheet(rows,'流水'),'虚构账单.xlsx','cleaning')
  const project = selectSheetHeader(raw,raw.versions[0],2)
  const input = versionById(project,project.modules.cleaning.inputId)
  const tail: Query = {action:'removeTailRows',columns:[],mode:'',value:'1',sheet:'',target:'',extra:''}
  const filter: Query = {...tail,action:'filter',mode:'equals',columns:['账务类型'],filterValues:['收款'],filterDisplay:true}
  const plan: Query[] = [tail,filter,{...tail,action:'number',columns:['收入'],value:''}]
  const filtered = replayQuery(input,[tail,filter],[])
  assert.equal(columnTotal(filtered,2),'30.30')
  assert.deepEqual(filtered.sourceRows,[4,6])
  assert.deepEqual(filtered.rows.slice(1).map(/* 取出筛选后金额以核对账单合计。 */ row=>row[2]),['10.10','20.20'])
  const grid = replayQuery(input,plan,[])
  const result = resultVersion(input,'cleaning',grid.rows,'cleaning',{tableSteps:plan},'表格工作台')
  result.sourceRows = grid.sourceRows
  project.versions.push(result)
  project.modules.cleaning.resultId = result.id

  const restored = migrateProject(await unpackProject(await packProject(project)))
  const saved = versionById(restored,restored.modules.cleaning.resultId!)
  const recovered = replayQuery(versionById(restored,restored.modules.cleaning.inputId),queryHistory(saved)!,[])
  assert.deepEqual(recovered.rows,saved.rows)
  assert.deepEqual(recovered.sourceRows,[4,6])
  assert.equal(columnTotal(recovered,2),'30.30')
  const sheet = read(exportWorksheet(recovered.rows,'结果')).Sheets['结果']
  assert.equal(sheet['!ref'],'A1:C3')
  assert.deepEqual([sheet.A2.t,sheet.A2.v,sheet.A3.v],['s',rows[3][0],rows[5][0]])
  assert.deepEqual([sheet.C2.t,sheet.C2.v,sheet.C3.v],['n',10.1,20.2])
})
