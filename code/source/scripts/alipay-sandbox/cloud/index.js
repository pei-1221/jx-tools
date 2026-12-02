'use strict'
const { verify, createPublicKey } = require('node:crypto')

const collectionName = 'jx_alipay_sandbox'
const environmentId = 'jianxu-tools-d7ggoxvsq472cd602'
const moduleFor = new Map([['cleaning-month', 'cleaning'], ['attendance-month', 'attendance']])
const period = 30 * 24 * 60 * 60 * 1000

function response(statusCode, body) {
  return { mpserverlessComposedResponse: true, isBase64Encoded: false, statusCode,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }, body }
}

function verifiedFields(body, config) {
  const fields = Object.create(null)
  for (const [key, value] of new URLSearchParams(body)) {
    if (Object.hasOwn(fields, key)) throw Error('duplicate field')
    fields[key] = value
  }
  if (fields.sign_type !== 'RSA2' || !fields.sign) throw Error('missing signature')
  if (!config.JX_SB_APP_ID || !config.JX_SB_SELLER_ID || !config.JX_SB_ALIPAY_PUBLIC_KEY) throw Error('sandbox unconfigured')
  const rawKey = config.JX_SB_ALIPAY_PUBLIC_KEY.trim()
  const publicKey = rawKey.includes('BEGIN PUBLIC KEY') ? rawKey.replace(/\\n/g, '\n')
    : createPublicKey({ key: Buffer.from(rawKey, 'base64'), type: 'spki', format: 'der' })
  const signed = Object.keys(fields).filter(k => k !== 'sign' && k !== 'sign_type' && fields[k] !== '')
    .sort().map(k => k + '=' + fields[k]).join('&')
  if (!verify('RSA-SHA256', Buffer.from(signed), publicKey, Buffer.from(fields.sign, 'base64'))) throw Error('signature mismatch')
  if (fields.app_id !== config.JX_SB_APP_ID || fields.seller_id !== config.JX_SB_SELLER_ID) throw Error('merchant mismatch')
  if (!/^JXSB[a-f0-9]{32}$/.test(fields.out_trade_no) || !/^19\.9(?:0)?$/.test(fields.total_amount)) throw Error('invalid order or amount')
  if (!['TRADE_SUCCESS', 'TRADE_FINISHED', 'WAIT_BUYER_PAY', 'TRADE_CLOSED'].includes(fields.trade_status)) throw Error('invalid status')
  return fields
}

async function readRecord(reference) {
  const result = await reference.get()
  if (result.code) throw Error('database read failed')
  const record = Array.isArray(result.data) ? result.data[0] : result.data
  if (!record) throw Error('missing sandbox record')
  return record
}

async function updateRecord(reference, values) {
  const result = await reference.update(values)
  if (result.code || result.updated === 0) throw Error('database update failed')
}

async function settle(db, fields, now) {
  const result = await db.runTransaction(async transaction => {
    const records = transaction.collection(collectionName)
    const orderRef = records.doc(fields.out_trade_no)
    const order = await readRecord(orderRef)
    const module = moduleFor.get(order.product)
    if (order.kind !== 'order' || order.cents !== 1990 || !module || !/^sb_[a-z0-9_]{1,32}$/.test(order.owner)) throw Error('invalid sandbox order')
    if (fields.trade_status === 'WAIT_BUYER_PAY' || fields.trade_status === 'TRADE_CLOSED') return
    if (!/^\d{10,64}$/.test(fields.trade_no || '')) throw Error('invalid transaction id')
    if (order.status === 'paid' && order.tradeNo === fields.trade_no) return
    if (order.status !== 'pending') throw Error('unexpected order state')
    const walletRef = records.doc('wallet_' + order.owner)
    const wallet = await readRecord(walletRef)
    if (wallet.kind !== 'wallet' || wallet.owner !== order.owner) throw Error('invalid sandbox wallet')
    const key = module + 'Until'
    if (!Number.isSafeInteger(wallet[key]) || wallet[key] < 0) throw Error('invalid expiry')
    const expiresAt = Math.max(now, wallet[key]) + period
    await updateRecord(walletRef, { [key]: expiresAt })
    await updateRecord(orderRef, { status: 'paid', tradeNo: fields.trade_no, paidAt: now, expiresAt })
  })
  if (result && result.code) throw Error('transaction failed')
}

function receiver(getDatabase, config, clock = Date.now) {
  return async function receive(event) {
    if (!event || event.httpMethod !== 'POST') return response(405, 'failure')
    const headers = event.headers || {}
    const contentType = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1]
    if (typeof contentType !== 'string' || contentType.split(';')[0].trim().toLowerCase() !== 'application/x-www-form-urlencoded') return response(415, 'failure')
    if (typeof event.body !== 'string' || Buffer.byteLength(event.body) > 90000) return response(400, 'failure')
    let fields
    try {
      const body = Buffer.from(event.body, event.isBase64Encoded === true ? 'base64' : 'utf8')
      if (body.length > 65536) return response(413, 'failure')
      fields = verifiedFields(body.toString('utf8'), config)
    } catch {
      return response(400, 'failure')
    }
    try {
      await settle(getDatabase(), fields, clock())
      return response(200, 'success')
    } catch {
      return response(503, 'failure')
    }
  }
}

let db
exports.receiver = receiver
exports.main = receiver(() => {
  if (!db) {
    const cloudbase = require('@cloudbase/node-sdk')
    db = cloudbase.init({ env: environmentId, throwOnCode: true }).database()
  }
  return db
}, process.env)
