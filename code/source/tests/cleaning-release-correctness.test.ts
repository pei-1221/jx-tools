import assert from 'node:assert/strict'
import test from 'node:test'
import { read } from 'xlsx'
import { createProject, migrateProject, resultVersion } from '../src/domain/project.ts'
import { packProject, unpackProject } from '../src/domain/project-package.ts'
import { exportWorksheet } from '../src/domain/spreadsheet.ts'
import { gridOf, replayQuery, type Query } from '../src/cleaning/table-query.ts'
import { checkFollowingReviews } from '../src/cleaning/query-review.ts'
import { columnTotal } from '../src/cleaning/table-totals.ts'
import { restoreCleaningSums, sumPolicy, sumReview } from '../src/cleaning/restore-sums.ts'

const sum: Query = {action:'group', columns:['组'], mode:'sum', value:'金额', target:'合计', sheet:'', extra:''}
const sort: Query = {...sum, action:'sort', mode:'asc'}
const manual: Query = {...sum, action:'manual', columns:['合计']}

void test('汇总金额相同时，反转排序后人工修正继续属于原分组，重开和导出一致',
  /* 重现上线检查的错组场景，并在改变行位置后核对最终工作簿。 */ async () => {
    const p=createProject(exportWorksheet([['组','金额'],['甲',10],['乙',10]],'明细'),'明细.xlsx','cleaning')
    const source=p.versions[0]
    const before=replayQuery(source,[sum,sort],[])
    const row=before.rows.findIndex(/* 找到将被手工修正的甲组。 */ r=>r[0]==='甲')
    const choice={id:-row,original:10,value:'15',groupKey:before.groupKeys![row-1]!}
    const fix={...manual, decisions:[choice]}
    const plan=[sum,{...sort,mode:'desc'},fix]
    const after=replayQuery(source,plan,[],true)
    assert.deepEqual(new Map(after.rows.slice(1) as [string,number|string][]),new Map<string,number|string>([['甲','15'],['乙',10]]))
    assert.notEqual(after.rows[row][0],'甲')
    const saved=resultVersion(source,'cleaning',after.rows,'cleaning',{tableSteps:plan,sumPolicy,groupKeys:after.groupKeys},'手工核对')
    saved.sourceRows=after.sourceRows
    p.versions.push(saved)
    const restored=migrateProject(await unpackProject(await packProject(p)))
    assert.deepEqual(gridOf(restored.versions[1]).groupKeys,after.groupKeys)
    const output=replayQuery(restored.versions[0],plan,[],true)
    const sheet=read(exportWorksheet(output.rows,'结果')).Sheets['结果']
    const target=output.rows.findIndex(/* 从导出顺序重新定位甲组。 */ r=>r[0]==='甲')
    assert.equal(sheet['B'+(target+1)].v,'15')
    const gone={...sum,action:'filter' as const,mode:'equals',value:'乙'}
    assert.throws(/* 删除原分组后不得把决定套用到另一组。 */ ()=>replayQuery(source,[sum,gone,fix],[]),/重新核对/)
    const old={...manual,decisions:[{id:-row,original:10,value:'15'}]}
    assert.throws(/* 旧版缺少身份时拒绝根据行位置改写后续记录。 */ ()=>checkFollowingReviews([old]),/重新核对/)
    saved.operation!.config={tableSteps:[sum,old],sumPolicy:'decimal-sum-v1'}
    const pending=restoreCleaningSums(p).project.versions[1]
    assert.ok(sumReview(pending))
    assert.deepEqual(pending.rows,saved.rows)
  })

void test('百分比在原列、再次计算和历史快照中均保留应有的十进制精度',
  /* 覆盖正负百分比、极小比例及曾保存浮点尾差的项目。 */ () => {
    const p=createProject(exportWorksheet([['比例'],['12.3%'],['1.1%'],['-0.0075%']],'比例'),'比例.xlsx','cleaning')
    const source=p.versions[0], percent: Query={...sum,action:'percent',columns:['比例']}
    const formula: Query={...sum,action:'formula',columns:[],value:'[比例]*100',target:'还原值'}
    const old=resultVersion(source,'cleaning',[['比例'],[12.3/100],[1.1/100],[-0.0075/100]],'cleaning',
      {sumPolicy:'decimal-sum-v1',tableSteps:[percent]},'旧比例')
    old.sourceRows=source.sourceRows
    p.versions.push(old)
    assert.equal(restoreCleaningSums(p).project.versions[1].rows[1][0],0.123)
    assert.deepEqual(replayQuery(source,[percent,formula],[]).rows.slice(1),[[0.123,12.3],[0.011,1.1],[-0.000075,-0.0075]])
  })

void test('大额合计跨过数值精度上限时逐分保真，后续求和与 XLSX 文本回读一致',
  /* 同时核对分组结果、表底合计、再次汇总以及最终文件的单元格类型。 */ () => {
    const source=createProject(exportWorksheet([['组','金额'],['甲',99999999999999.9],['甲',0.01],['乙','-0.00123']],'金额'),'金额.xlsx','cleaning').versions[0]
    const out=replayQuery(source,[sum],[])
    assert.equal(out.rows[1][1],'99999999999999.91')
    assert.equal(columnTotal(out,1),'99,999,999,999,999.90877')
    assert.equal(columnTotal(gridOf(source),1),'99,999,999,999,999.90877')
    const again=replayQuery(source,[sum,{...sum,value:'合计',target:'复核'}],[])
    assert.deepEqual(again.rows[1],out.rows[1])
    const cell=read(exportWorksheet(out.rows,'汇总')).Sheets['汇总'].B2
    assert.equal(cell.t,'s')
    assert.equal(cell.v,'99999999999999.91')
    assert.equal(read(exportWorksheet(out.rows,'汇总')).Sheets['汇总'].B3.t,'n')
  })
