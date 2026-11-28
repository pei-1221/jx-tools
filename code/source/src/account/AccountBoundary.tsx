import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import {sourceForVersion} from '../domain/project'
import {dataTask} from '../workers/client'
import {activeGuest, partitionGuest} from './guest-project'
import { continueGuest, clearClosedProject, currentSpace, initialGuest, sameSpace, switchSpace, type ProjectSpace } from '../domain/local-project'
import { accountApi, accountsEnabled, AccountRequestError, type AccountUser } from './client'
import { AccountContext } from './context'
import { AccountDialog } from './AccountDialog'
import './account.css'

const cleanupKey = 'jx-confirmed-closed-project'
const channelKey = 'jx-workspace-change'
type Active = { viewKey?:string; space: ProjectSpace; user: AccountUser | null }
/** 接到切换通知立即卸载旧项目；新窗口必须核验服务端会话才可读取账号空间。 */
export function AccountBoundary({ children }: { children: ReactNode }) {
  const [active,setActive] = useState<Active | null>(null)
  const [message,setMessage] = useState(''), [modal,setModal] = useState<'login' | 'logout' | null>(null)
  const latest = useRef<Active | null>(null), channel = useRef<BroadcastChannel | null>(null)
  const sequence = useRef(0), pendingCleanup = useRef<string | null>(null)
  const changing = useRef(false)
  const intent=useRef<ReturnType<typeof activeGuest>>(undefined)
  function openLogin() {
    intent.current=latest.current ? activeGuest(latest.current.space) : undefined
    setModal('login')
  }
  const waiting=useRef<(space?:ProjectSpace)=>void>(undefined)
  function finishLogin(space?:ProjectSpace) {
    const resolve=waiting.current
    waiting.current=undefined
    intent.current=undefined
    resolve?.(space)
  }
  function loginToContinue():Promise<ProjectSpace|undefined> {
    if(!latest.current || latest.current.user || waiting.current)return Promise.resolve(undefined)
    openLogin()
    return new Promise(resolve=>{waiting.current=resolve})
  }
  const lock = useCallback((reason: string) => {
    finishLogin(); sequence.current++; latest.current = null; setActive(null); setModal(null); setMessage(reason)
  }, [])
  /** 广播非敏感代号；即使通知丢失，数据库仍会在每次事务时核验身份。 */
  const notify = useCallback((generation: string) => {
    channel.current?.postMessage(generation)
    try { localStorage.setItem(channelKey,generation) } catch { /* 只读浏览器仍可由频道收到通知。 */ }
  }, [])
  /** 装载前重新核对身份，不允许先展示旧表再异步清除。 */
  const enter = useCallback(async (reconcile = false) => {
    const turn = ++sequence.current
    try {
      // 仅对已收到服务端注销成功且用户勾选清理的项目执行恢复。
      let closed=pendingCleanup.current
      try { closed ??= sessionStorage.getItem(cleanupKey) } catch { /* 仍可重试当前页面的清理。 */ }
      if (closed) {
        try { await clearClosedProject(closed) }
        catch { lock('账号已注销，本机项目清理尚未完成。请重新打开工作台重试。'); return }
        pendingCleanup.current=null
        try { sessionStorage.removeItem(cleanupKey) } catch { /* 重复删除同一旧账号键是安全的。 */ }
      }
      let space: ProjectSpace
      try { space = await currentSpace() }
      catch {
        // 存储不可用时保留公开帮助、导航与游客界面；项目读写仍会显示存储错误。
        if (turn === sequence.current) { latest.current = { space: initialGuest, user:null }; setActive(latest.current); setMessage('') }
        return
      }
      let user: AccountUser | null = null
      if (space.owner !== null || (reconcile && accountsEnabled)) {
        if (!accountsEnabled) throw Error('此账号工作区需要连接账号服务。')
        user = (await accountApi.session()).user
        if (!sameSpace(space, await currentSpace())) throw Error('身份已切换，请重新打开工作台。')
        if ((user?.id ?? null) !== space.owner) {
          space = await switchSpace(space,user?.id ?? null)
          notify(space.generation)
        }
      }
      if (turn !== sequence.current) return
      latest.current = { space: { ...space, validUntil: user?.expires },user }; setActive(latest.current); setMessage('')
    } catch { if (turn === sequence.current) lock('暂时无法确认工作区，请重新打开。已保存的项目保留在本机。') }
  }, [lock,notify])
  useEffect(() => {
    void enter()
    const bc = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(channelKey) : null
    channel.current = bc
    /** 持有旧身份的标签页只能由用户手动重新进入。 */
    const changed = () => lock('身份已在其他标签页切换，已暂停自动保存。')
    const storage = (e: StorageEvent) => { if (e.key === channelKey) changed() }
    /** 检查失焦、休眠及浏览器历史恢复期间错过的身份切换。 */
    const check = async () => {
      const before = latest.current
      if (!before || changing.current) return
      try {
        const space = await currentSpace()
        if (latest.current !== before || changing.current) return
        if (!sameSpace(space,before.space)) return changed()
        if (before.user) {
          const state = await accountApi.session()
          if (latest.current !== before || changing.current) return
          if (state.user?.id !== before.user.id) lock('登录已失效，请重新打开工作台。')
          else if (state.user.devices!==before.user.devices || state.user.hasPassword!==before.user.hasPassword || state.user.label!==before.user.label) {
            latest.current={...before,user:state.user}; setActive(latest.current)
          }
        }
      } catch { if (before.user && latest.current === before && !changing.current) lock('暂时无法验证账号，请重新打开工作台。') }
    }
    const hide = (e: PageTransitionEvent) => { if (e.persisted) lock('请重新打开工作台以确认当前身份。') }
    bc?.addEventListener('message',changed)
    window.addEventListener('storage',storage); window.addEventListener('focus',check); window.addEventListener('pageshow',check); window.addEventListener('pagehide',hide)
    const refresh = () => { if (document.visibilityState==='visible') void check() }
    const interval = window.setInterval(refresh,60_000)
    document.addEventListener('visibilitychange',refresh)
    const invalidate = () => { sequence.current++ }
    return () => {
      window.clearInterval(interval); document.removeEventListener('visibilitychange',refresh)
      finishLogin(); invalidate(); channel.current = null; bc?.close()
      window.removeEventListener('storage',storage); window.removeEventListener('focus',check); window.removeEventListener('pageshow',check); window.removeEventListener('pagehide',hide)
    }
  }, [enter,lock])
  useEffect(() => {
    if (!active?.user) return
    const timer = setTimeout(() => lock('登录已到期，请重新打开工作台。'), Math.max(0,active.user.expires - Date.now()))
    return () => clearTimeout(timer)
  }, [active,lock])
  /** 串行切换服务器会话和本机身份，并广播失效信号。 */
  async function change(operation: () => Promise<AccountUser | null>, clearLocal = false) {
    const before = latest.current
    if (!before || !navigator.locks) throw Error('请使用支持安全切换的浏览器。')
    await navigator.locks.request(channelKey, async () => {
      if (latest.current !== before || !sameSpace(before.space, await currentSpace())) { lock('身份已切换，请重新打开工作台。'); return }
      const guest=modal==='login' && !before.user ? activeGuest(before.space) : undefined
      if (modal==='login' && guest!==intent.current)throw Error('当前项目已变化，请关闭登录窗口后重试。')
      if (!window.dispatchEvent(new CustomEvent('jx-before-account-switch',{cancelable:true,detail:{continuing:!!guest}}))) throw Error('请先完成当前操作，应用或取消预览后再切换。')
      const parts=guest?partitionGuest(guest.project,guest.tool):undefined
      changing.current = true
      try {
        if(parts){
          await dataTask('validate',{project:parts.current})
          if(parts.remaining)await dataTask('validate',{project:parts.remaining})
          if(latest.current!==before || activeGuest(before.space)!==guest)throw Error('当前项目已变化，请重新登录。')
        }
        let user: AccountUser | null
        try { user = await operation() }
        catch (error) {
          if (error instanceof AccountRequestError && error.status < 500) throw error
          notify(crypto.randomUUID())
          lock('未能确认本次切换结果，请重新打开工作台。')
          return
        }
        try {
          if (clearLocal && before.space.owner && !user) {
            pendingCleanup.current=before.space.owner
            try { sessionStorage.setItem(cleanupKey,before.space.owner) } catch { /* 保留内存中的恢复标记。 */ }
          }
          if(guest && activeGuest(before.space)!==guest)throw Error('当前项目已变化。')
          const carry=!!(guest && parts && user)
          const space = carry
            ? await continueGuest(before.space,user!.id,user!.expires,guest!.project,parts!.current,parts!.remaining)
            : await switchSpace(before.space,user?.id ?? null,clearLocal)
          if(carry)guest!.adopt(parts!.current)
          if (clearLocal) {
            pendingCleanup.current=null
            try { sessionStorage.removeItem(cleanupKey) } catch { /* 已完成的清理允许再次执行。 */ }
          }
          notify(space.generation)
          latest.current = { space: { ...space, validUntil: user?.expires },user,viewKey:carry?(before.viewKey??before.space.generation):undefined }
          setModal(null); setActive(latest.current); finishLogin(carry?latest.current.space:undefined)
        } catch { notify(crypto.randomUUID()); lock(clearLocal ? '账号已注销，本机清理待重试。请重新打开工作台。' : '身份已变更，请重新打开工作台。') }
      } finally { changing.current = false }
    })
  }
  if (!active) return <main className="jx-account-locked" role="status">{message || '正在打开工作台…'}{message && <button onClick={() => void enter(true)}>重新打开工作台</button>}</main>
  const guest=intent.current
  const continuingFile=guest ? sourceForVersion(guest.project,guest.project.modules[guest.tool].inputId).fileName : undefined
  return <AccountContext.Provider key={active.viewKey??active.space.generation} value={{ ...active,change,loginToContinue,login:openLogin,logout:() => setModal('logout') }}>
    {children}
    {modal && <AccountDialog continuingFile={continuingFile} mode={modal} user={active.user} change={change} close={() => {finishLogin();setModal(null)}} />}
  </AccountContext.Provider>
}
