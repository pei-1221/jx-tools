import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyQuery, gridOf, replayQuery } from '../src/cleaning/table-query.ts'
import type { Action, Query } from '../src/cleaning/table-query.ts'
import type { DataVersion } from '../src/domain/project.ts'
const input: DataVersion = {id:'a',label:'订单',kind:'source',sheetName:'订单',date1904:false,
  sourceRows:[2,3,4],rows:[['货号','数量','单价','优惠'],[' A ',2,100,10],['B',3,80,0],['B',1,150,20]]}
const prices: DataVersion = {...input,id:'b',sheetName:'映射',sourceRows:[2,3],rows:[['键','名称'],['A','鼠标'],['B','键盘']]}
function step(action:Action, overrides:Partial<Query>={}):Query {
  return {action,columns:[],mode:'',value:'',extra:'',sheet:'',target:'结果',...overrides}
}
void test('清洗、计算、整行排序、历史重放均不改变输入',()=>{
  const steps=[step('trim',{columns:['货号']}),step('formula',{value:'[数量]*[单价]-[优惠]'}),step('sort',{columns:['结果'],mode:'desc'})]
  const out=replayQuery(input,steps,[])
  assert.deepEqual(out.rows.slice(1).map(r=>r.at(-1)),[240,190,130])
  assert.deepEqual(out.sourceRows,[3,2,4])
  assert.equal(input.rows[1][0],' A ')
  assert.throws(()=>replayQuery(input,[step('formula',{value:'[数量]/0'})],[]),/第 2 行.*零/)
})
void test('汇总、组合去重、筛选及追加匹配',()=>{
  const clean=applyQuery(gridOf(input), step('trim',{columns:['货号']}),[],false)
  assert.deepEqual(applyQuery(clean,step('group',{columns:['货号'],mode:'sum',value:'数量'}),[],false).rows.slice(1),[['A',2],['B',4]])
  const matched = applyQuery(clean, step('tables',{mode:'match',sheet:'b',columns:['货号'],value:'键',extra:'名称'}),[prices],false)
  assert.deepEqual(matched.rows.slice(1).map(r=>r.at(-1)),['鼠标','键盘','键盘'])
  assert.equal(applyQuery(clean,step('tables',{mode:'append',sheet:'a'}),[input],false).rows.length,7)
  assert.deepEqual(applyQuery(clean,step('filter',{columns:['货号'],mode:'equals',value:'B'}),[],false).sourceRows,[3,4])
  assert.deepEqual(applyQuery(clean,step('unique',{columns:['货号','数量']}),[],false).sourceRows,[2,3,4])
  assert.deepEqual(applyQuery(clean,step('distinct',{columns:['货号']}),[],false).sourceRows,[2,3])
  assert.throws(()=>applyQuery(clean,step('tables',{mode:'match',columns:['货号'],sheet:'a',value:'货号',extra:'数量'}),[input],false),/重复/)
})
void test('表头金额、舍入和日期整理可重放，空白保留',()=>{
  const sample: DataVersion = {...input,rows:[['金额','日期'],['￥ 1,234.56 元','2026/11/1'],[null,'2026/11/2']],sourceRows:[2,3]}
  const query=[step('amount',{columns:['金额']}),step('round',{columns:['金额'],mode:'1'}),
    step('date',{columns:['日期'],mode:'YYYY-MM-DD'})]
  assert.deepEqual(replayQuery(sample,query,[]).rows.slice(1),[[1234.6,'2026-11-01'],[null,'2026-11-02']])
  assert.equal(sample.rows[1][0],'￥ 1,234.56 元')
})
void test('混合日期逐格转换、保留和人工更正按原行重放',()=>{
  const sample:DataVersion={...input,rows:[['序号','日期'],[1,45294],[7,'2024-13-08'],[8,20240105],[9,null]],sourceRows:[2,8,9,10]}
  const sorted=step('sort',{columns:['序号'],mode:'desc'})
  const q=step('date',{columns:['日期'],mode:'YYYY-MM-DD',review:true})
  const review={issues:[] as import('../src/cleaning/query-review.ts').Issue[],duplicates:[]}
  const grid=applyQuery(replayQuery(sample,[sorted],[]),q,[],false,review)
  assert.deepEqual(grid.rows.slice(1).map(r=>r[1]),[null,'2024-01-05','2024-13-08','2024-01-03'])
  assert.deepEqual(review.issues.map(i=>[i.id,i.row,i.reason]),[[8,3,'月份 13 无效']])
  for (const value of [undefined,'2024/2/29']) {
    const decided={...q,decisions:[{id:8,original:'2024-13-08',value}]}
    assert.equal(replayQuery(sample,[sorted,decided],[]).rows[3][1],value?'2024-02-29':'2024-13-08')
    assert.equal(replayQuery(sample,[decided],[]).rows[2][1],value?'2024-02-29':'2024-13-08')
  }
  assert.equal(sample.rows[1][1],45294)
})
void test('校验原值、重复组选行与同名列改名后历史一致',()=>{
  const source:DataVersion={...input,rows:[['单号','电话','电话'],['A','13800000001',null],['A','1380000000','x']],sourceRows:[2,3]}
  const review:import('../src/cleaning/query-review.ts').Review={issues:[],duplicates:[]}
  applyQuery(gridOf(source),step('phone',{columns:['电话'],review:true}),[],false,review)
  assert.equal(review.issues[0].reason,'手机号少1位')
  const distinct=step('distinct',{columns:['单号'],keepRows:[{key:'["A"]',id:3}]})
  const kept=applyQuery(gridOf(source),distinct,[],false,review)
  assert.deepEqual(kept.sourceRows,[3])
  assert.deepEqual(review.duplicates[0].rows,[1,2])
  assert.deepEqual(replayQuery(source,[step('rename',{columns:['电话'],target:'联系方式'}),step('required',{columns:['电话'],review:true,decisions:[{id:2,original:null,value:'补录'}]})],[]).rows[1],['A','13800000001','补录'])
})

void test('四舍五入时显式保留文本原值，可在人工修正后转换为数字',()=>{
  const sample: DataVersion={...input,rows:[['金额'],['3.14'],[3.14]],sourceRows:[2,3]}
  const rounding=step('round',{columns:['金额'],mode:'1',review:true})
  const decision={id:2,original:'3.14'}
  const keep=replayQuery(sample,[{...rounding,decisions:[decision]}],[])
  assert.deepEqual(keep.rows.slice(1),[['3.14'],[3.1]])
  const change=replayQuery(sample,[{...rounding,decisions:[{...decision,value:'3.14'}]}],[])
  assert.deepEqual(change.rows.slice(1),[[3.1],[3.1]])
})

void test('填充按当前行序跨页，保留空白边界、布尔值和数字类型', () => {
  const values = [null, 0, ...Array<string>(21).fill(' '), false, '', '采购', null]
  const source: DataVersion = {...input, rows: [['部门','行号'], ...values.map((v,i) => [v,i])],
    sourceRows: values.map((_,i) => i + 2)}
  const run = (action: Action) => replayQuery(source, [step(action, {columns:['部门']})], [])
  const down = run('fillDown')
  assert.deepEqual(down.rows.slice(1).map(r => r[0]), [null, ...Array<number>(22).fill(0), false, false, '采购', '采购'])
  const up = run('fillUp')
  assert.deepEqual(up.rows.slice(1).map(r => r[0]), [0, 0, ...Array<boolean>(22).fill(false), '采购', '采购', null])
  const sorted = replayQuery(source, [step('sort', {columns:['行号'],mode:'desc'}), step('fillDown', {columns:['部门']})], [])
  assert.deepEqual(sorted.rows.slice(1).reverse(), up.rows.slice(1))
  assert.deepEqual(down.sourceRows, source.sourceRows)
  assert.deepEqual(down.rows.slice(1).map(r => r[1]), values.map((_,i) => i))
  assert.deepEqual(source.rows.slice(1).map(r => r[0]), values)
})

void test('指定值保留前导零，只覆盖空格、空串和缺失单元格', () => {
  const source: DataVersion = {...input, rows:[['员工','分组'],['甲'],['乙','\t'],['丙',''],['丁',0],['戊',false]],sourceRows:[2,3,4,5,6]}
  const fill = (value: string) => replayQuery(source, [step('fillValue', {columns:['分组'],value})], [])
  assert.deepEqual(fill('001').rows.slice(1).map(r => r[1]), ['001','001','001',0,false])
  assert.throws(() => fill('　 '), /输入填充值/)
  assert.throws(() => fill('a'.repeat(32768)), /长度上限/)
  const blank: DataVersion = {...input,rows:[['部门'],[null],[' ']],sourceRows:[2,3]}
  for (const action of ['fillDown','fillUp'] as const) {
    assert.deepEqual(replayQuery(blank,[step(action,{columns:['部门']})],[]).rows,blank.rows)
  }
})

void test('按分隔符拆分列，保留首尾和中间空段、不同段数及前导零', () => {
  const source:DataVersion = {...input, rows:[['单号','地区','金额'],['A','华东/上海/浦东',1200],
    ['B','华东//浦东',860],['C','/北京/',0],['D','001',20],['E'],['F',false,8]],
    sourceRows:[2,3,4,5,6,7]}
  const split=step('split',{columns:['地区'],mode:'slash',outputNames:['大区','城市','区县']})
  const result=replayQuery(source,[split],[])
  assert.deepEqual(result.headers,['单号','地区','大区','城市','区县','金额'])
  assert.deepEqual(result.rows.slice(1).map(r=>r.slice(2,5)),[
    ['华东','上海','浦东'],['华东',null,'浦东'],[null,'北京',null],['001',null,null],[null,null,null],[false,null,null]])
  assert.deepEqual(result.sourceColumns,[0,1,-1,-1,-1,2])
  assert.deepEqual(result.sourceRows,source.sourceRows)
  assert.equal(source.rows[2][1],'华东//浦东')
  const replaced=replayQuery(source,[{...split,keepOriginal:false},step('sort',{columns:['金额'],mode:'desc'})],[])
  assert.deepEqual(replaced.headers,['单号','大区','城市','区县','金额'])
  assert.deepEqual(replaced.sourceColumns,[0,-1,-1,-1,2])
  assert.equal(replaced.rows[1][4],1200)
})

void test('自定义分隔符按字面值匹配，整表决定宽度，默认列名避让已有字段', () => {
  const rows=[['地区','地区.1'],...Array.from({length:21},()=>['华东']),['001.*02.*03']]
  const source:DataVersion={...input,rows,sourceRows:rows.slice(1).map((_,i)=>i+2)}
  const split=step('split',{columns:['地区'],mode:'custom',value:'.*'})
  const result=replayQuery(source,[split],[])
  assert.deepEqual(result.headers,['地区','地区.1 (2)','地区.2','地区.3','地区.1'])
  assert.deepEqual(result.rows.at(-1)?.slice(1,4),['001','02','03'])
  for(const outputNames of [['地区','城市','区县'],['大区','城市',' 城市 '],['大区','','区县'],['大区']]){
    assert.throws(()=>replayQuery(source,[{...split,outputNames}],[]),/列名|配置/)
  }
  assert.throws(()=>replayQuery(source,[{...split,value:''}],[]),/分隔符/)
  assert.throws(()=>replayQuery(source,[{...split,value:'#'}],[]),/没有找到/)
  const wide:DataVersion={...source,rows:[['地区'],['/'.repeat(256)]],sourceRows:[2]}
  assert.throws(()=>replayQuery(wide,[{...split,mode:'slash'}],[]),/上限/)
})

void test('拆分后的时间来源列和异常地址在保存恢复、排序后仍指向原列', async () => {
  const {address}=await import('../src/cleaning/query-review.ts')
  const source:DataVersion={...input,rows:[['地区','交易时间'],['华东/上海',0.375]],sourceRows:[2]}
  const split=step('split',{columns:['地区'],mode:'slash',outputNames:['大区','城市']})
  const output=replayQuery(source,[split],[])
  const reopened=gridOf({...source,rows:output.rows,operation:{module:'cleaning',config:{tableSteps:[split],sourceColumns:output.sourceColumns},reason:'表格工作台'}})
  assert.deepEqual(reopened,output)
  assert.equal(reopened.rows[1][3],0.375)
  assert.equal(reopened.sourceColumns?.[3],1)
  assert.equal(address(reopened,1,3,{r:0,c:0},2),'B2')
  assert.equal(address(reopened,1,1,{r:0,c:0},2),'结果 B2')
})

void test('保留列按输入顺序，调序覆盖所有行并保留日期、时间和来源坐标', () => {
  const source: DataVersion = {...input, sourceRows:[2,4],
    rows:[['账号','日期','时间','金额'],['001',45300,0.375,10],['002',null,null]],
    dateCells:[[1,1,'yyyy/m/d','2024/1/9'],[1,2,'h:mm:ss','9:00:00']]}
  const plan = [step('keepColumns',{columns:['金额','时间','账号']}),
    step('orderColumns',{columns:['时间','金额','账号']})]
  const kept = replayQuery(source,plan.slice(0,1),[])
  assert.deepEqual(kept.headers,['账号','时间','金额'])
  const result = replayQuery(source,plan,[])
  assert.deepEqual(result.rows,[['时间','金额','账号'],[0.375,10,'001'],[null,null,'002']])
  assert.deepEqual(result.dateCells,[[1,0,'h:mm:ss','9:00:00']])
  assert.deepEqual(result.sourceColumns,[2,3,0])
  assert.deepEqual(result.sourceRows,[2,4])
  assert.equal(source.rows[1][0],'001')
})

void test('编辑前一步移除被使用的列时，错误指出后续步骤和列名', () => {
  const steps = [step('keepColumns',{columns:['数量','货号']}),step('sort',{columns:['优惠'],mode:'asc'})]
  assert.throws(()=>replayQuery(input,steps,[]),/第 2 步「排序」.*优惠/)
  for (const columns of [[],['数量','数量'],['不存在']])
    assert.throws(()=>replayQuery(input,[step('keepColumns',{columns})],[]))
  assert.throws(()=>replayQuery(input,[step('orderColumns',{columns:['数量']})],[]),/列数/)
})

void test('列调整支持空数据，禁止重名列改变身份而误用后续规则', () => {
  const empty: DataVersion = {...input,sourceRows:[],rows:[['数量','单价']]}
  assert.deepEqual(replayQuery(empty,[step('orderColumns',{columns:['单价','数量']})],[]).rows,[['单价','数量']])
  const ambiguous: DataVersion = {...empty,rows:[['金额','金额']]}
  assert.throws(()=>replayQuery(ambiguous,[step('keepColumns',{columns:['金额 (2)']})],[]),/唯一列名/)
})
