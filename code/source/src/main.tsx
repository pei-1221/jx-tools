import { AccountSettings } from './account/AccountSettings'
import { AccountBoundary } from './account/AccountBoundary'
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
import './membership/current-rule-actions.css'
import './membership/schedule-settings.css'
import './project-ui/project-dialogs.css'
import './cleaning/dropdown-buttons.css'
import './project-ui/data-project-panel.css'
import './account/personal-account.css'
import './cleaning/cleaning-plans.css'
import './project-ui/backup-files.css'
import './membership/limited-free.css'
import './project-ui/report-supplement.css'

/** 解析页面路由并装载相应工具或后台。 */
function App() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const tool = tools.find(/* 查找首个满足“pathname等于'/' + item.path”的记录。 */ (item) => pathname === '/' + item.path)
  if (pathname === '/help-admin') return <div className="app-frame"><AttendanceHelp /><PublicOperations /><header className="guide-admin-header"><b>JX</b><strong>JX TOOLS</strong><span>管理后台</span></header><main className="workspace site-workspace"><HelpAdmin /></main></div>
  const home = pathname === '/'
  const mode = tool?.path ?? (home ? 'home' : undefined)

  if (pathname === '/admin') return <Navigate to="/" replace />

  return (
    <AccountBoundary><div className="app-frame">
      <AttendanceHelp />
      <PublicOperations />
      <TopNavigation key={pathname} currentTool={tool?.path} />
      <main className={'workspace' + (tool ? '' : ' site-workspace')}>
        {pathname === '/account' && <AccountSettings />}
        {!mode && pathname !== '/account' && <InformationPage path={pathname} />}
        <ImportCheck mode={mode} onContinue={/* 用户确认输入后按工具标识进入对应模块。 */ (tool) => navigate('/' + tool)} />
      </main>
    </div></AccountBoundary>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root')
createRoot(root).render(
  <HashRouter>
    <App />
  </HashRouter>
)
