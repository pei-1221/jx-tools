import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { accountsEnabled, request } from '../account/client'
import { useAccount } from '../account/context'
import { AccountModal } from '../account/AccountFields'
import { moduleNames, yuan, type Balance, type PaidModule } from '../../server/user-account/member-catalog'
import { PurchasePreview, type MembershipOffer } from './PurchasePreview'
import './membership.css'

const features: Record<PaidModule, string> = {
  attendance: '保存并复用排班规则',
  cleaning: '保存并复用清洗步骤',
}
const modules = Object.keys(features) as PaidModule[]
const scope = modules.map(key => moduleNames[key]).join('、')
const expansion = '新模块纳入全模块会员后，有效期内自动获得使用权，到期日不变。'

/** 预览套餐与真实交易独立，打开或确认预览均不会创建交易。 */
function offersFor(module: PaidModule): MembershipOffer[] {
  return [
    { name: moduleNames[module] + '月卡', cents: 1990, days: 30, scope: moduleNames[module], feature: features[module], single: true },
    { name: '全模块月卡', cents: 4900, days: 30, scope, feature: '使用已纳入模块的全部会员功能', single: false },
    { name: '全模块季卡', cents: 9900, days: 90, scope, feature: '使用已纳入模块的全部会员功能', single: false },
  ]
}

/** 同一商品目录驱动购买卡片和确认信息。尚无收款渠道时仅展示真实开放状态。 */
export function MembershipPage() {
  const { user, login } = useAccount()
  const [module, setModule] = useState<PaidModule>('attendance')
  const [dialog, setDialog] = useState<MembershipOffer | 'trial' | null>(null)
  const [balance, setBalance] = useState<Balance>()
  const [balanceError, setBalanceError] = useState('')
  useEffect(() => {
    let current = true
    if (user && accountsEnabled) request<Balance>('membership').then(value => { if (current) setBalance(value) })
      .catch(() => { if (current) setBalanceError('暂时无法读取权益余额，请稍后重新打开页面。') })
    return () => { current = false }
  }, [user])
  return <section className="site-page jx-membership" aria-labelledby="membership-title">
    <h1 id="membership-title">会员套餐</h1>
    <div className="member-trial"><div><strong>新账号免费试用</strong><span>考勤、数据清洗各 1 次</span></div>
      <button type="button" className="member-link" onClick={() => setDialog('trial')}>去试用 →</button></div>
    {balance && <p className="member-balance">我的权益 {balance.memberUntil > Date.now() ? '会员有效至 '+new Date(balance.memberUntil).toLocaleDateString('zh-CN', {timeZone:'Asia/Shanghai'})+' ' : ''}{balance.memberUntil <= Date.now() && '当前无有效会员'}{modules.filter(key => balance.packs[key] > 0).map(key => <span key={key}> · 历史{moduleNames[key]}次包 {balance.packs[key]} 次</span>)}</p>}
    {balanceError && <p role="status">{balanceError}</p>}
    <div className="member-cards">
      {offersFor(module).map(offer => <article key={offer.single ? 'single' : offer.name}>
        <h2>{offer.single ? '单模块月卡' : offer.name}</h2>
        <p className="member-price"><strong>¥{yuan(offer.cents)}</strong> / {offer.days} 天</p>
        {offer.single ? <div role="group" aria-label="选择月卡模块" className="member-modules">
          {modules.map(key => <button key={key} type="button" aria-pressed={module === key} onClick={() => setModule(key)}>{moduleNames[key]}</button>)}
        </div> : <p>{offer.scope}</p>}
        <p>{offer.feature}</p>
        <button className="member-buy" type="button" onClick={() => setDialog(offer)}>购买{offer.name}</button>
      </article>)}
    </div>
    <section className="member-rules"><h2>使用规则</h2><dl>
      <div><dt>有效期</dt><dd>从开通当天起计算，手动续费。</dd></div>
      <div><dt>全模块权益</dt><dd>{expansion}</dd></div>
    </dl></section>
    {dialog && dialog !== 'trial' && <PurchasePreview offer={dialog} expansion={expansion} close={() => setDialog(null)} />}
    {dialog === 'trial' && <AccountModal busy={false} title="选择试用模块" close={() => setDialog(null)}>
      <div className="member-details">{(Object.keys(moduleNames) as PaidModule[]).map(key => <div key={key} className="member-trial-option"><strong>{moduleNames[key]}</strong>
          <span>{balance ? '剩余 '+balance.trial[key]+' 次试用' : '免费体验 1 次'}</span>
          {accountsEnabled && user ? <Link to={'/'+key+'?reuse=1'}>进入工具</Link> : accountsEnabled ? <button type="button" className="member-link" onClick={() => { setDialog(null); login() }}>登录试用</button> : <Link to={'/'+key}>查看工具</Link>}</div>)}
          {!accountsEnabled && <p>付费功能试用需连接账号服务。</p>}</div>
    </AccountModal>}
  </section>
}
