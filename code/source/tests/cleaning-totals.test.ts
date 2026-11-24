import assert from 'node:assert/strict'
import test from 'node:test'
import {applyQuery} from '../src/cleaning/table-query.ts'
import type {Query, Grid} from '../src/cleaning/table-query.ts'
import {columnTotal, groupedSumColumn} from '../src/cleaning/table-totals.ts'
import {DecimalSum} from '../src/cleaning/decimal-sum.ts'

const group:Query={action:'group',columns:['组'],mode:'sum',value:'金额',target:'汇总结果',extra:'',sheet:''}
const headers=['组','金额']
const grid:Grid={headers,rows:[headers,['甲',0.1],['甲',0.2],['乙',-0.1234],['乙','0.1']],sourceRows:[1,2,3,4]}

void test('分组按十进制累计，保留小额、负数和数值类型',/* 验证分组按十进制累计，保留小额、负数和数值类型。 */ ()=>{
  const result=applyQuery(grid,group,[],false)
  assert.deepEqual(result.rows.slice(1),[['甲',0.3],['乙',-0.0234]])
  assert.equal(columnTotal(result,1),'0.2766')
  const sum=new DecimalSum()
  for(const x of [1e21,0.01,-1e21,1e-7]) sum.add(x)
  assert.equal(sum.value(),0.0100001)
})
void test('表尾合计跨页，按筛选结果重算，核对信息独立于数据',/* 验证表尾合计跨页，按筛选结果重算，核对信息独立于数据。 */ ()=>{
  const rows=[headers,...Array.from({length:45},/* 构造跨页的两组金额数据。 */ (_,i)=>[i%2?'甲':'乙',0.1])]
  const large={...grid,rows,sourceRows:rows.slice(1).map(/* 为跨页合计样本生成来源行号。 */ (_,i)=>i+1)}
  assert.equal(columnTotal(large,1),'4.50')
  const filtered=applyQuery(large,{...group,action:'filter',mode:'equals',value:'甲'},[],false)
  assert.equal(columnTotal(filtered,1),'2.20')
  assert.equal(filtered.rows.length,23)
  assert.equal(columnTotal({...grid,rows:[headers,['甲',null],['乙','待核对']]},1),'含非数值')
  assert.equal(columnTotal({...grid,rows:[headers]},1),'0.00')
})
void test('汇总列跟随改名、筛选与保留列，计数不自动显示金额合计',/* 验证汇总列跟随改名、筛选与保留列，计数不自动显示金额合计。 */ ()=>{
  const rename:Query={...group,action:'rename',columns:['汇总结果'],target:'实付合计'}
  assert.equal(groupedSumColumn([group,rename,{...group,action:'filter'}]),'实付合计')
  assert.equal(groupedSumColumn([group,{...group,action:'keepColumns'}]),undefined)
  assert.equal(groupedSumColumn([{...group,mode:'count'}]),undefined)
})
