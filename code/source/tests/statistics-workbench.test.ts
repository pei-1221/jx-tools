import test from 'node:test'
import assert from 'node:assert/strict'
import {makeReport,reportFormats} from '../src/statistics/report.ts'
import {initialConfig,monthOf,type Sheet} from '../src/statistics/config.ts'
import {captureTemplate,bindTemplate} from '../src/statistics/template.ts'
import {executeTask} from '../src/workers/tasks.ts'
import {read} from 'xlsx'
import {createProject,resultVersion} from '../src/domain/project.ts'
import {validateProject} from '../src/domain/project-validation.ts'
const sheet:Sheet={rows:[['部门','报销日期','金额','报销人'],['研发','2025-11-02',80,'林'],['研发','2026-10-02',100,'周'],['研发','2026-11-02',50.1,'周'],['研发','2026-11-03',69.9,'林'],['运营','2026-11-04',30,'周']],date1904:false,sourceRows:[2,3,4,5,6]}
const config={...initialConfig(sheet),months:['2026-11'],metrics:['sum','count','unique','avg','min','max','share','mom','yoy'] as ReturnType<typeof initialConfig>['metrics']}
void test('分组、合计、环比和同比使用不同的数据范围，明细和分母可追溯',()=>{
 const r=makeReport(sheet,config),line=r.lines.find(l=>l.axis[0][1]==='研发')!
 assert.deepEqual(line.values.slice(2),[120,2,2,60,50.1,69.9,0.8,0.2,0.5]);assert.equal(r.poolCount,5);assert.equal(r.visibleCount,3)
 assert.equal(r.grid.at(-1)![4],2)
 assert.deepEqual(r.details(line.axis,r.columns.at(-2)!,true),[2]);assert.deepEqual(r.details(line.axis,r.columns.at(-3)!,true),[3,4,5])
 const narrow=makeReport(sheet,{...config,filters:[{field:1,values:['2026-11']}]});assert.equal(narrow.lines[0].values.at(-2),'缺少上期数据')
})
void test('相同模板在下月重排列后生成真正的工作簿，金额和百分比为数值',async()=>{
 const t=captureTemplate(sheet,{...config,cross:true,sort:{id:JSON.stringify(['2026-11','sum']),direction:-1}})
 const next:Sheet={...sheet,rows:[['金额','报销人','部门','报销日期'],[100,'林','研发','2026-11-01'],[125,'周','研发','2026-12-01']],sourceRows:[2,3]}
 const c=bindTemplate(t,next),r=makeReport(next,c);assert.deepEqual(c.months,['2026-12']);assert.equal(c.sort?.id,JSON.stringify(['2026-12','sum']));assert.equal(r.grid[1][1],125)
 const out=await executeTask({kind:'statisticsFile',input:{sheet:next,template:t,remaining:1000}}) as {bytes:Uint8Array}
 const book=read(out.bytes,{type:'array',cellNF:true}),ws=book.Sheets['统计结果']
 assert.equal(ws.B2.v,125);assert.equal(ws.I2.z,'0.00%');assert.equal(ws.I2.v,0.25);assert.ok(reportFormats(r).cells.length)
 await assert.rejects(executeTask({kind:'statisticsFile',input:{sheet:next,template:t,remaining:1}}),/超过/)
 assert.throws(()=>bindTemplate(t,{...next,rows:[['金额','报销人','部门','部门']]}),/匹配字段/)
})
void test('1904 日期系统、空行、上游合计及无效金额按源行处理',()=>{
 assert.equal(monthOf(0,true),'1904-01');assert.equal(monthOf('2026年2月',false),'2026-02')
 const input={...sheet,rows:[...sheet.rows,[],['合计','',999,'']],footerRows:1 as const};assert.equal(makeReport(input,config).sum,150)
 assert.throws(()=>makeReport({...sheet,rows:[...sheet.rows,['研发','2026-11-01','错误','周']]},config),/第 7 行金额/)
})
void test('项目保留统计配置与可转给其他工具的结果，包括只有计数的报表',()=>{
 const p=createProject(new TextEncoder().encode('部门,报销人\n财务,张\n行政,王'),'名单.csv','statistics'),v=p.versions[0]
 const c=initialConfig(v),r=makeReport(v,c);assert.deepEqual(c.metrics,['count'])
 const configuration={group:'0',amount:'',report:c},out=resultVersion(v,'statistics',r.grid,'statistics',configuration,'报表汇总')
 p.versions.push(out);p.modules.statistics={inputId:v.id,config:configuration,resultId:out.id};validateProject(p)
 assert.throws(()=>makeReport(v,{...c,amount:15}),/配置|设置/)
})
