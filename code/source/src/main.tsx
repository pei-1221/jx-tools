import { AttendanceHelp } from './attendance/AttendanceHelp'
import { HelpAdmin } from './help-admin/HelpAdmin'
import { Admin } from './admin/Admin'
import { PublicOperations } from './operations/PublicOperations'
import { createRoot } from 'react-dom/client'
import { HashRouter, useLocation, useNavigate } from 'react-router-dom'
import { ImportCheck } from './ImportCheck'
import { InformationPage } from './InformationPages'
import { TopNavigation } from './TopNavigation'
import { tools } from './tool-directory'
import './style.css'
import './attendance/review.css'
import './site-shell.css'

function App() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const tool = tools.find((item) => pathname === '/' + item.path)
  const home = pathname === '/'
  const mode = tool?.path ?? (home ? 'home' : undefined)

  if (pathname === '/admin') return <Admin />

  return (
    <div className="app-frame">
      <AttendanceHelp />
      <PublicOperations />
      <TopNavigation key={pathname} currentTool={tool?.path} />
      <main className={'workspace' + (tool ? '' : ' site-workspace')}>
        {pathname === '/help-admin' ? <HelpAdmin /> : <>
          {!mode && <InformationPage path={pathname} />}
          <ImportCheck mode={mode} onContinue={(tool) => navigate('/' + tool)} />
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
