import { createRoot } from 'react-dom/client'
import { HashRouter, useLocation } from 'react-router-dom'
import '../style.css'
import { Admin } from './Admin'

/** 链接中的令牌变化时重新装载页面，避免沿用上一条邀请或找回密码的状态。 */
function AdminSite() {
  const { search } = useLocation()
  return <Admin key={search} />
}

const root = document.getElementById('root')
if (!root) throw new Error('缺少页面根节点')
createRoot(root).render(<HashRouter><AdminSite /></HashRouter>)
