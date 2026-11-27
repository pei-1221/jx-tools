import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { accountsEnabled, request } from '../account/client'
import { useAccount } from '../account/context'
import { AccountModal } from '../account/AccountFields'
import { moduleNames, products, yuan, type Balance, type PaidModule } from '../../server/user-account/member-catalog'
import { PurchasePreview, type MembershipOffer } from './PurchasePreview'
import './membership.css'

const features: Record<PaidModule, string> = {
  attendance: '保存并复用排班规则',
  cleaning: '保存并复用清洗步骤',
  statistics: '复用报表模板及批量生成报表',
}
const modules = Object.keys(moduleNames) as PaidModule[]
const scope = modules.map(key => moduleNames[key]).join('、')
const expansion = '新模块纳入全模块会员后，有效期内自动获得使用权，到期日不变。'
const renewal = '同一范围提前续费，从原到期时刻顺延。到期后续费，从重新开通时起算。不同范围各自计时，重叠天数不折算。'
const expiryTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

/** 预览套餐与真实交易独立，打开或确认预览均不会创建交易。 */
function offersFor(module: PaidModule): MembershipOffer[] {
  return Object.values(products)
    .filter(product => product.scope === module || product.scope === 'all')
    .map(product => ({
      ...product,
      scopeName: product.scope === 'all' ? scope : moduleNames[product.scope],
      feature: product.scope === 'all' ? '全部会员功能不限次使用' : features[product.scope] + '，不限次',
    }))
}

/** 同一商品目录驱动购买卡片和确认信息。尚无收款渠道时仅展示真实开放状态。 */
export function MembershipPage() {
  const { user, login } = useAccount()
  const [module, setModule] = useState<PaidModule>('attendance')
  const [dialog, setDialog] = useState<MembershipOffer | 'trial' | null>(null)
  const [accountBalance, setAccountBalance] = useState<{ owner: string; balance?: Balance; error?: string }>()
  useEffect(() => {
    let current = true
    if (user && accountsEnabled) request<Balance>('membership').then(balance => {
      if (current) setAccountBalance({ owner: user.id, balance })
    }).catch(() => {
      if (current) setAccountBalance({ owner: user.id, error: '暂时无法读取权益余额，请稍后重新打开页面。' })
    })
    return () => { current = false }
  }, [user])
  const account = accountBalance?.owner === user?.id ? accountBalance : undefined
  const balance = account?.balance
  const trialPending = account?.error ? '试用余额暂不可用' : '正在查询试用余额'
  const active = balance ? [
    { name: '全模块', until: balance.memberUntil },
    ...modules.map(key => ({ name: moduleNames[key], until: balance.moduleUntil?.[key] ?? 0 })),
  ].filter(plan => plan.until > Date.now()) : []
  return <section className="site-page jx-membership" aria-labelledby="membership-title">
    <h1 id="membership-title">会员套餐</h1>
    <div className="member-trial"><div><strong>新账号免费试用</strong><span>{scope}各 1 次</span></div>
      <button type="button" className="member-link" onClick={() => setDialog('trial')}>去试用 →</button></div>
    {balance && <p className="member-balance">
      我的权益 {active.length ? active.map(plan => plan.name + '有效至 ' + expiryTime.format(plan.until)).join(' · ') + '（北京时间）' : '当前无有效会员'}
      {modules.filter(key => balance.packs[key] > 0).map(key => <span key={key}> · 历史{moduleNames[key]}次包 {balance.packs[key]} 次</span>)}
    </p>}
    {account?.error && <p role="status">{account.error}</p>}
    <div className="member-cards">
      {offersFor(module).map(offer => <article key={offer.scope === 'all' ? offer.name : 'single'}>
        <h2>{offer.scope === 'all' ? offer.name : '单模块月卡'}</h2>
        <p className="member-price"><strong>¥{yuan(offer.cents)}</strong> / {offer.days} 天</p>
        {offer.scope !== 'all' ? <div role="group" aria-label="选择月卡模块" className="member-modules">
          {modules.map(key => <button key={key} type="button" aria-pressed={module === key} onClick={() => setModule(key)}>{moduleNames[key]}</button>)}
        </div> : <p>{offer.scopeName}</p>}
        <p>{offer.feature}</p>
        <button className="member-buy" type="button" onClick={() => setDialog(offer)}>购买{offer.name}</button>
      </article>)}
    </div>
    <section className="member-rules"><h2>使用规则</h2><dl>
      <div><dt>有效期与续费</dt><dd>从开通时刻起算，手动续费。{renewal}</dd></div>
      <div><dt>全模块权益</dt><dd>{expansion}</dd></div>
    </dl></section>
    {dialog && dialog !== 'trial' && <PurchasePreview offer={dialog} expansion={expansion} renewal={renewal} close={() => setDialog(null)} />}
    {dialog === 'trial' && <AccountModal busy={false} title="选择试用模块" close={() => setDialog(null)}>
      <div className="member-details">{modules.map(key => <div key={key} className="member-trial-option"><strong>{moduleNames[key]}</strong>
          <span>{balance ? '剩余 '+balance.trial[key]+' 次试用' : user ? trialPending : '免费体验 1 次'}</span>
          {accountsEnabled && user ? <Link to={'/'+key+'?reuse=1'}>进入工具</Link> : accountsEnabled ? <button type="button" className="member-link" onClick={() => { setDialog(null); login() }}>登录试用</button> : <Link to={'/'+key}>查看工具</Link>}</div>)}
          {!accountsEnabled && <p>付费功能试用需连接账号服务。</p>}</div>
    </AccountModal>}
  </section>
}
