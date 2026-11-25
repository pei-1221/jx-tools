import test from 'node:test'
import assert from 'node:assert/strict'
import { main } from '../src/usage-stats/function.ts'
import { clearLegacyUsageSettings } from '../src/operations/client.ts'

void test('旧客户端无法向统计云函数提交事件或读取报表', /* 验证无需数据库配置也能返回稳定的停用响应。 */ async () => {
  assert.deepEqual(JSON.parse((await main({httpMethod:'GET'})).body), {online:false})
  assert.deepEqual(JSON.parse((await main({httpMethod:'POST'})).body), {accepted:false})
  assert.equal((await main()).statusCode,410)
})
void test('浏览器清理旧统计标识时保留项目和其他配置', /* 模拟之前授权的浏览器，并确认重复清理安全。 */ () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  const values = new Set(['jx-usage-consent','jx-usage-device','project'])
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{removeItem: /* 删除指定的测试键。 */ (k:string)=>values.delete(k)}})
  try {
    clearLegacyUsageSettings()
    clearLegacyUsageSettings()
    assert.deepEqual([...values],['project'])
  } finally {
    if (previous) Object.defineProperty(globalThis,'localStorage',previous)
    else Reflect.deleteProperty(globalThis,'localStorage')
  }
})
