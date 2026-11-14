import { createRoot } from 'react-dom/client'
import { HashRouter, useLocation, useNavigate } from 'react-router-dom'
import { ImportCheck } from './ImportCheck'
import { InformationPage } from './InformationPages'
import { TopNavigation } from './TopNavigation'
import { AdminPage } from './admin/AdminPage'
import { OperationsShell } from './operations/OperationsShell'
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

  return (
    <div className="app-frame">
      <TopNavigation key={pathname} currentTool={tool?.path} />
      <main
        className={
          'workspace' +
          (pathname === '/admin'
            ? ' admin-workspace'
            : tool
              ? ''
              : ' site-workspace')
        }
      >
        {pathname === '/admin' ? (
          <AdminPage />
        ) : (
          <>
            {!mode && <InformationPage path={pathname} />}
            <ImportCheck
              mode={mode}
              onContinue={(tool) => navigate('/' + tool)}
            />
          </>
        )}
      </main>
      <OperationsShell pathname={pathname} />
    </div>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing application root')
createRoot(root).render(
  <HashRouter>
    <App />
  </HashRouter>,
)
