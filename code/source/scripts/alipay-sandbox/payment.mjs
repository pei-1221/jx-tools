import { randomUUID, sign, verify } from 'node:crypto'
import { products } from '../../server/user-account/member-catalog.ts'
import { grantPaidOrder } from '../../server/user-account/membership.ts'

const gateway = 'https://openapi-sandbox.dl.alipaydev.com/gateway.do'
const orders = 'sandbox-alipay-orders'

function canonical(fields) {
  return Object.keys(fields).sort().filter(key => fields[key] !== '')
    .map(key => key + '=' + fields[key]).join('&')
}

export function signedSandboxCheckout(order, product, config) {
  if (!/^JXSB[a-f0-9]{32}$/.test(order)) throw Error('需要沙箱测试订单号')
  if (!['cleaning-month', 'attendance-month'].includes(product)) throw Error('请选择单模块月卡')
  const item = products[product]
  const timestamp = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ')
  const fields = {
    app_id: config.appId, method: 'alipay.trade.page.pay', charset: 'utf-8',
    sign_type: 'RSA2', timestamp, version: '1.0', notify_url: config.notifyUrl,
    biz_content: JSON.stringify({out_trade_no: order, total_amount: (item.cents / 100).toFixed(2),
      subject: item.name, product_code: 'FAST_INSTANT_TRADE_PAY'}),
  }
  const signature = sign('RSA-SHA256', Buffer.from(canonical(fields)), config.privateKey)
  return gateway + '?' + new URLSearchParams({...fields, sign: signature.toString('base64')})
}

export async function checkout(accounts, token, product, config) {
  const order = 'JXSB' + randomUUID().replaceAll('-', '')
  const url = signedSandboxCheckout(order, product, config)
  await accounts.withMember(token, (store, owner) =>
    store.put(orders, order, {owner, product, cents: products[product].cents}))
  return { order, url }
}

function parseNotification(body, config) {
  const params = new URLSearchParams(body)
  const fields = Object.create(null)
  for (const [key, value] of params) {
    if (Object.hasOwn(fields, key)) throw Error('重复字段')
    fields[key] = value
  }
  if (fields.sign_type !== 'RSA2' || !fields.sign) throw Error('通知缺少签名')
  const signature = Buffer.from(fields.sign, 'base64')
  delete fields.sign
  delete fields.sign_type
  if (!verify('RSA-SHA256', Buffer.from(canonical(fields)), config.alipayPublicKey, signature)) throw Error('签名不匹配')
  if (fields.app_id !== config.appId || fields.seller_id !== config.sellerId) throw Error('收款方不匹配')
  return fields
}

export function notificationHandler(store, config, now = Date.now) {
  return async (req, res) => {
    if (req.url !== '/sandbox/alipay/notify' || req.method !== 'POST') {
      res.writeHead(404).end()
      return
    }
    try {
      if (req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded') throw Error('通知格式错误')
      let length = 0
      const chunks = []
      for await (const chunk of req) {
        length += chunk.length
        if (length > 65536) throw Error('通知过长')
        chunks.push(chunk)
      }
      const data = parseNotification(Buffer.concat(chunks).toString('utf8'), config)
      const order = await store.get(orders, data.out_trade_no)
      if (!order || !/^\d{1,9}(\.\d{1,2})?$/.test(data.total_amount)) throw Error('订单或金额无效')
      const [yuan, fraction = ''] = data.total_amount.split('.')
      if (Number(yuan) * 100 + Number(fraction.padEnd(2, '0')) !== order.cents) throw Error('金额不匹配')
      if (data.trade_status === 'TRADE_SUCCESS' || data.trade_status === 'TRADE_FINISHED') {
        if (!data.trade_no) throw Error('缺少平台交易号')
        await grantPaidOrder(store, data.out_trade_no, order, now())
      } else if (!['WAIT_BUYER_PAY','TRADE_CLOSED'].includes(data.trade_status)) throw Error('未知交易状态')
      res.writeHead(200, {'Content-Type':'text/plain'}).end('success')
    } catch {
      res.writeHead(400, {'Content-Type':'text/plain'}).end('failure')
    }
  }
}
