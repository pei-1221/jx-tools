import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { accountsEnabled, request } from '../account/client'
import { useAccount } from '../account/context'
import { AccountModal } from '../account/AccountFields'
import { moduleNames, products, yuan, type Balance, type PaidModule, type ProductId } from '../../server/user-account/member-catalog'
import './membership.css'

/** 同一商品目录驱动购买卡片和确认信息。尚无收款渠道时仅展示真实开放状态。 */
export function MembershipPage() {
  const { user, login } = useAccount()
  const [module, setModule] = useState<PaidModule>('attendance')
  const [dialog, setDialog] = useState<ProductId | 'trial' | null>(null)
  const [balance, setBalance] = useState<Balance>()
  const [balanceError, setBalanceError] = useState('')
  const pack = module === 'attendance' ? 'attendance-pack' : 'cleaning-pack'
  useEffect(() => {
    let current = true
    if (user && accountsEnabled) request<Balance>('membership').then(value => { if (current) setBalance(value) })
      .catch(() => { if (current) setBalanceError('暂时无法读取权益余额，请稍后重新打开页面。') })
    return () => { current = false }
  }, [user])
  const product = dialog && dialog !== 'trial' ? products[dialog] : null
  return <section className="site-page jx-membership" aria-labelledby="membership-title">
    <h1 id="membership-title">会员与次包</h1>
    <div className="member-trial"><div><strong>新账号免费试用</strong><span>考勤、数据清洗各 1 次</span></div>
      <button type="button" className="member-link" onClick={() => setDialog('trial')}>去试用 →</button></div>
    {balance && <p className="member-balance">我的权益 {balance.memberUntil > Date.now() ? '会员有效至 '+new Date(balance.memberUntil).toLocaleDateString('zh-CN', {timeZone:'Asia/Shanghai'})+' ' : ''}考勤次包 {balance.packs.attendance} 次 · 清洗次包 {balance.packs.cleaning} 次</p>}
    {balanceError && <p role="status">{balanceError}</p>}
    <div className="member-cards">
      <article><h2>单模块次包</h2><p className="member-price"><strong>¥{yuan(products[pack].cents)}</strong> / 3 次</p>
        <p>次数长期有效，可重复购买。</p>
        <div role="group" aria-label="次包适用模块" className="member-modules">
          {(Object.keys(moduleNames) as PaidModule[]).map(key => <button key={key} type="button" aria-pressed={module === key} onClick={() => setModule(key)}>{moduleNames[key]}</button>)}
        </div><p>{module === 'attendance' ? '跨月复用规则，自动匹配多套班次。' : '对新表一键复用已保存的清洗步骤。'}</p>
        <button className="member-buy" type="button" onClick={() => setDialog(pack)}>购买{products[pack].name}</button></article>
      {(['month','quarter'] as const).map(id => <article key={id}><h2>{products[id].name}</h2>
        <p className="member-price"><strong>¥{yuan(products[id].cents)}</strong> / {id === 'month' ? '月' : '季'}</p>
        <p>全部已上线会员功能，<br/>有效期内不限次。</p>
        {id === 'quarter' && <p>折合 ¥{yuan(products[id].cents / products[id].months)} / 月。</p>}
        <button className="member-buy" type="button" onClick={() => setDialog(id)}>购买{id === 'month' ? '月卡' : '季卡'}</button></article>)}
    </div>
    <section className="member-rules"><h2>使用规则</h2><dl>
      <div><dt>次包扣次</dt><dd>每批新数据成功领取结果后扣 1 次，原任务修正、重复导出免费。</dd></div>
      <div><dt>权益顺序</dt><dd>会员有效期内优先使用会员权益，次包余额保留。</dd></div>
    </dl></section><p className="member-foot">月卡和季卡均为手动续费。</p>
    {dialog && <AccountModal busy={false} title={product ? '购买'+product.name : '选择试用模块'} close={() => setDialog(null)}>
      {product ? <div className="member-details"><strong className="member-price">¥{yuan(product.cents)}</strong>
        <p>{'count' in product ? moduleNames[product.module]+'专用 · 3 次 · 长期有效' : '全模块 · '+product.months+' 个月 · 手动续费'}</p>
        <p role="status">收款暂未开放。</p><button type="button" className="secondary" onClick={() => setDialog(null)}>返回</button></div> :
        <div className="member-details">{(Object.keys(moduleNames) as PaidModule[]).map(key => <div key={key} className="member-trial-option"><strong>{moduleNames[key]}</strong>
          <span>{balance ? '剩余 '+balance.trial[key]+' 次试用' : '免费体验 1 次'}</span>
          {accountsEnabled && user ? <Link to={'/'+key+'?reuse=1'}>进入工具</Link> : accountsEnabled ? <button type="button" className="member-link" onClick={() => { setDialog(null); login() }}>登录试用</button> : <Link to={'/'+key}>查看工具</Link>}</div>)}
          {!accountsEnabled && <p>付费功能试用需连接账号服务。</p>}</div>}
    </AccountModal>}
  </section>
}
