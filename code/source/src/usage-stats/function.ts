import cloudbase from '@cloudbase/node-sdk'
import process from 'node:process'
import { handle } from './handler.ts'
import type { UsageDB, Mark } from './service.ts'

const env = process.env.USAGE_ENV_ID
if (!env) throw Error('请配置 USAGE_ENV_ID')
const app = cloudbase.init({ env })
const db = app.database()
const collection = db.collection('jx_attendance_usage')
const allowed = new Set((process.env.USAGE_ADMIN_UIDS ?? '').split(',').map(/* 清理管理员编号配置两端的空格。 */ s => s.trim()).filter(Boolean))
const storage: UsageDB = {
  /** 同日同设备同一步骤共用一个主键，重复和并行上报均覆盖相同值。 */
  async save(id, device, stage) { await collection.doc(id).set({ device, stage }) },
  /** 只扫描所选日期内的主键，使用稳定游标避免较大偏移量。 */
  async page(after, until) {
    const result = await collection.where({ _id: db.command.gt(after).and(db.command.lt(until)) }).orderBy('_id', 'asc').limit(100).get()
    if (!Array.isArray(result.data)) throw Error('读取失败')
    return result.data as Mark[]
  },
}
/** 从可信调用上下文读取登录身份，忽略请求中的任何账号信息。 */
export async function main(event: Record<string, unknown>) {
  return handle(event, storage, /* 从云端会话获取访问者身份。 */ () => app.auth().getUserInfo(), allowed, 'https://jianxutools.cn', process.env.USAGE_PAUSED !== '1')
}
