import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ToolIcon } from '../ToolIcon'
import { useAccount } from './context'
import { request, type AccountUser } from './client'
import { SecurityDialog } from './AccountSettings'
import { readPlans, type Plan, type Category } from './personal-plans'
import type { Balance } from '../../server/user-account/member-catalog'
import './personal-account.css'

const categories = ['cleaning','attendance'] as const
const titles = { cleaning:'清洗方案', attendance:'考勤方案' }
const modules = {cleaning:'数据清洗',attendance:'考勤核对'}
const monthCardExpiry = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
type Result<T> = T | 'error' | null
function balanceText(value:Result<Balance>, key:Category, now:number) {
  if (!value) return '读取中…'
  if (value === 'error') return '暂时无法读取'
  const moduleUntil = value.moduleUntil?.[key] ?? 0
  if (moduleUntil > now) return '月卡 · 有效至 '+monthCardExpiry.format(moduleUntil).replaceAll('/', '-')
  if (value.memberUntil > now) return '有效至 '+new Date(value.memberUntil).toLocaleDateString('zh-CN',{timeZone:'Asia/Shanghai'})
  return [value.trial[key] && '可试用 '+value.trial[key]+' 次',value.packs[key] && '剩余 '+value.packs[key]+' 次'].filter(Boolean).join(' · ') || '试用已用完'
}

function Chevron({direction}:{direction:'right'|'down'|'up'|'left'}) {
  return <svg className={'jx-personal-chevron '+direction} aria-hidden="true" width="13" height="13" viewBox="0 0 16 16" fill="none"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
}

function SettingsIcon({password}:{password?:boolean}) {
  return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={password?'M15 3a5 5 0 0 0-4.7 6.7L3 17v4h4v-3h3v-3l2.3-2.3A5 5 0 1 0 15 3Z M16 7h.01':'M9 4H4v16h5 M10 12h10 M16 8l4 4-4 4'}/></svg>
}

/** 每次打开都重新按已验证的本机工作区读取，只展示名称及其大纲。 */
function Drawer({user,close,password}:{user:AccountUser;close:()=>void;password:()=>void}) {
  const account=useAccount(), space=account.space
  const dialog=useRef<HTMLDialogElement>(null), back=useRef<HTMLButtonElement>(null)
  const previous=useRef<Category|null>(null)
  const [category,setCategory]=useState<Category|null>(null),[expanded,setExpanded]=useState<string|null>(null)
  const [plans,setPlans]=useState<Record<Category,Result<Plan[]>>>({cleaning:null,attendance:null})
  const [wallet,setWallet]=useState<Result<Balance>>(null)
  const [checkedAt,setCheckedAt]=useState(Date.now)
  useEffect(()=>{const el=dialog.current;el?.showModal();return ()=>el?.close()},[])
  useEffect(()=>{
    let current=true
    const update=(key:Category,list:Result<Plan[]>)=>{if(current)setPlans(p=>({...p,[key]:list}))}
    for(const key of categories) readPlans(space,key).then(list=>update(key,list),()=>update(key,'error'))
    request<Balance>('membership').then(data=>{if(current){setCheckedAt(Date.now());setWallet(data)}},()=>{if(current)setWallet('error')})
    return ()=>{current=false}
  },[space])
  useEffect(()=>{
    if (!wallet || wallet === 'error') return
    const expiries = [wallet.memberUntil, ...categories.map(key=>wallet.moduleUntil?.[key] ?? 0)]
    const nextExpiry = Math.min(...expiries.filter(until=>until > checkedAt))
    if (!Number.isFinite(nextExpiry)) return
    // 30 天可能超过浏览器的单次定时上限，到期前分段等待。
    const delay = Math.max(0, Math.min(nextExpiry - Date.now(), 2_147_483_647))
    const timer = window.setTimeout(()=>setCheckedAt(Date.now()), delay)
    return ()=>window.clearTimeout(timer)
  },[wallet,checkedAt])
  useEffect(()=>{
    if(category){previous.current=category;back.current?.focus()}
    else if(previous.current) dialog.current?.querySelector<HTMLButtonElement>('[data-category="'+previous.current+'"]')?.focus()
  },[category])
  function home(){setExpanded(null);setCategory(null)}
  const list=category?plans[category]:null
  return <dialog ref={dialog} className="jx-personal-drawer" aria-labelledby="jx-personal-title" onCancel={e=>{e.preventDefault();if(category)home();else close()}} onClick={e=>{if(e.target===dialog.current){const r=dialog.current.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right)close()}}}>
    <div className="jx-personal-layout">
      <div className="jx-personal-head">{category&&<button ref={back} className="jx-personal-icon" aria-label="返回个人面板" onClick={home}><Chevron direction="left"/></button>}
        <h2 id="jx-personal-title">{category?titles[category]:'个人面板'}</h2><button className="jx-personal-icon" aria-label="关闭个人面板" onClick={close}>×</button></div>
      {category?<section className="jx-personal-body" aria-label={titles[category]}>
        {list==='error'?<p role="status">暂时无法读取方案</p>:!list?<p role="status">读取中…</p>:!list.length?<p role="status">暂无{titles[category]}</p>:list.map(({name,outline})=>{
          const open=expanded===name
          return <article key={name} className="jx-personal-plan"><button className="jx-personal-row" aria-expanded={open} onClick={()=>setExpanded(open?null:name)}>
            <strong>{name}</strong><small>{outline?outline.length+(category==='cleaning'?' 步':' 项规则'):''}</small><Chevron direction={open?'up':'down'}/></button>
            {open&&(outline?.length?<ol className="jx-personal-outline">{outline.map((item,i)=><li key={i}><b>{item.title}</b>{item.lines.map((v,j)=><span key={j}>{v}</span>)}</li>)}</ol>:<p>{outline?'暂无明细':'此方案的明细无法读取'}</p>)}</article>
        })}
      </section>:<>
        <div className="jx-personal-body">
          <div className="jx-personal-user"><span className="top-avatar" aria-hidden="true">用</span><strong>{user.label}</strong></div>
          <section><h3>我的权益</h3>{categories.map(key=><div className="jx-personal-balance" key={key}><span>{modules[key]}</span><span>{balanceText(wallet,key,checkedAt)}</span></div>)}</section>
          <section><h3>我的方案</h3>{categories.map(key=><button className="jx-personal-row" data-category={key} key={key} onClick={()=>setCategory(key)}><ToolIcon name="folder"/><span>{titles[key]}</span><small>{Array.isArray(plans[key])?plans[key].length+' 个':plans[key]==='error'?'暂时无法读取':'…'}</small><Chevron direction="right"/></button>)}</section>
        </div>
        <div className="jx-personal-settings"><h3><Link to="/account" onClick={close}>账号设置</Link></h3>
          <button className="jx-personal-row" onClick={password}><SettingsIcon password/>修改密码</button>
          <button className="jx-personal-row" onClick={()=>{close();account.logout()}}><SettingsIcon/>退出账号</button></div>
      </>}
    </div>
  </dialog>
}

export function PersonalAccount({user}:{user:AccountUser}) {
  const account=useAccount(), [view,setView]=useState<'panel'|'password'|null>(null)
  return <div className="top-disclosure top-disclosure-end">
    <button className="top-control" type="button" aria-expanded={view==='panel'} aria-haspopup="dialog" onClick={()=>setView('panel')}><span className="top-avatar" aria-hidden="true">用</span>{user.label}<Chevron direction="down"/></button>
    {view==='panel'&&<Drawer user={user} close={()=>setView(null)} password={()=>setView('password')}/>}
    {view==='password'&&<SecurityDialog action={user.hasPassword?'change':'set'} user={user} change={account.change} close={()=>setView('panel')}/>}
  </div>
}
