import { useId, useState } from 'react'
import { AccountModal } from '../account/AccountFields'
import type { products, ProductId } from '../../server/user-account/member-catalog'

export type MembershipOffer = (typeof products)[ProductId] & { scopeName: string; feature: string }

/** 勾选仅限当前购买弹窗。查看协议保留选择，结束预览后重新购买需再次勾选。 */
export function PurchasePreview({ offer, expansion, renewal, close }: { offer: MembershipOffer; expansion: string; renewal: string; close: () => void }) {
  const id = useId()
  const [agreed, setAgreed] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [notice, setNotice] = useState<'会员服务协议' | '退款须知' | null>(null)
  const amount = (offer.cents / 100).toFixed(2)
  return <>
    <AccountModal title="确认订单" busy={false} close={close}>
      <div className="order-body">
        <section className="order-summary">
          <div className="order-product"><h3>{offer.name}</h3><strong className="order-price"><small>¥</small>{amount}</strong></div>
          <p>{offer.scopeName} · {offer.feature}</p>
          <div className="order-duration">自开通起 {offer.days} 天<span> · </span>手动续费</div>
        </section>
        <div className="order-consent">
          <input id={id} type="checkbox" aria-label="我已阅读并同意会员服务协议和退款须知" checked={agreed}
            onChange={event => { setAgreed(event.target.checked); setAcknowledged(false) }} />
          <div><label htmlFor={id}>我已阅读并同意</label><button type="button" className="order-link" aria-haspopup="dialog" onClick={() => setNotice('会员服务协议')}>《会员服务协议》</button>和<button type="button" className="order-link" aria-haspopup="dialog" onClick={() => setNotice('退款须知')}>《退款须知》</button></div>
        </div>
        <div className="order-footer">
          <p role="status">{acknowledged ? '购买流程演示完成，未产生订单或扣款。' : '预览模式 · 暂未收款'}</p>
          <div className="order-buttons"><button type="button" className="order-cancel" onClick={close}>取消</button>
            <button type="button" className="order-confirm" disabled={!agreed || acknowledged} onClick={() => setAcknowledged(true)}>确认购买</button></div>
        </div>
      </div>
    </AccountModal>
    {notice && <AccountModal title={notice} busy={false} close={() => setNotice(null)}>
      <div className="member-details">{notice === '会员服务协议' ? <>
        <p>所选套餐：{offer.name}，¥{amount}，自开通起 {offer.days} 天，手动续费。</p>
        <p>适用模块：{offer.scopeName}。{offer.feature}。</p>
        <p>{renewal}</p>
        {offer.scope === 'all' && <p>{expansion}</p>}
      </> : <>
        <p><strong>买错模块。</strong>购买单模块月卡时选错模块，且尚未使用该订单的付费功能，可申请全额原路退款。</p>
        <p><strong>重复扣款。</strong>同一笔订单重复扣款，退回重复扣取的金额。</p>
        <p><strong>付款后未开通。</strong>已付款但会员权益未开通，可选择补开所购权益或退回该笔实付款。</p>
        <p>申请时可将订单号和问题说明发送至 jxtools1221@foxmail.com。</p>
        <p>审阅稿：已使用后主动取消、服务中断的处理细则及退款时限待定。</p>
      </>}
      <div className="order-buttons"><button type="button" className="secondary" onClick={() => setNotice(null)}>返回购买</button></div></div>
    </AccountModal>}
  </>
}
