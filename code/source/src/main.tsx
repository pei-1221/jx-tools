import { AttendanceHelp } from './attendance/AttendanceHelp'
import { HelpAdmin } from './help-admin/HelpAdmin'
import { PublicOperations } from './operations/PublicOperations'
import { createRoot } from 'react-dom/client'
import { HashRouter, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ImportCheck } from './ImportCheck'
import { InformationPage } from './InformationPages'
import { TopNavigation } from './TopNavigation'
import { tools } from './tool-directory'
import './style.css'
import './attendance/review.css'
import './site-shell.css'

/** 解析页面路由并装载相应工具或后台。 */
function App() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const tool = tools.find(/* 查找首个满足“pathname等于'/' + item.path”的记录。 */ (item) => pathname === '/' + item.path)
  const home = pathname === '/'
  const mode = tool?.path ?? (home ? 'home' : undefined)

  if (pathname === '/admin') return <Navigate to="/" replace />

  return (
    <div className="app-frame">
      <AttendanceHelp />
      <PublicOperations />
      {pathname === '/help-admin' ? <header className="guide-admin-header"><b>JX</b><strong>JX TOOLS</strong><span>管理后台</span></header> : <TopNavigation key={pathname} currentTool={tool?.path} />}
      <main className={'workspace' + (tool ? '' : ' site-workspace')}>
        {pathname === '/help-admin' ? <HelpAdmin /> : <>
          {!mode && <InformationPage path={pathname} />}
          <ImportCheck mode={mode} onContinue={/* 用户确认输入后按工具标识进入对应模块。 */ (tool) => navigate('/' + tool)} />
        </>}
      </main>
    </div>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root')
createRoot(root).render(
  <HashRouter>
    <App />
  </HashRouter>
)
