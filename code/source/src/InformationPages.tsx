import { MembershipPage } from './membership/MembershipPage'
import { HelpCenter, SupportPage } from './HelpPages'
import { useRef } from 'react'
import { Link } from 'react-router-dom'
import { ToolIcon } from './ToolIcon'
import { tools } from './tool-directory'
import {
  FirstVisitGuide,
  homeGuide,
  useFirstVisitGuide,
} from './project-ui/FirstVisitGuide'

/** 展示首页工具入口与首次使用说明。 */
export function HomePage({
  fileName,
  ready,
  busy,
  canBackup,
  onContinue,
  onBackup,
  onRestore,
}: {
  fileName?: string
  ready: boolean
  busy: boolean
  canBackup: boolean
  onContinue: () => void
  onBackup: () => void
  onRestore: () => void
}) {
  const guide = useFirstVisitGuide('home')
  const restoreButton = useRef<HTMLButtonElement>(null)
  return (
    <div className="site-page site-home">
      <div className="site-heading">
        <h1>首页</h1>
        <div className="site-actions">
          {canBackup && (
            <button className="secondary" type="button" disabled={busy} onClick={onBackup}>
              备份项目
            </button>
          )}
          <button
            ref={restoreButton}
            className="secondary"
            type="button"
            disabled={busy || !ready}
            onClick={onRestore}
          >
            恢复项目
          </button>
        </div>
      </div>
      {guide.visible && (
        <FirstVisitGuide
          title="新手引导"
          className="home-guide"
          steps={homeGuide}
          onClose={/* 窗口关闭后，更新可见状态为假，将焦点移到目标控件。 */ () => {
            guide.setVisible(false)
            restoreButton.current?.focus()
          }}
        />
      )}
      {fileName && (
        <section className="home-recent" aria-labelledby="home-recent-title">
          <h2 id="home-recent-title">最近项目</h2>
          <div className="home-project-row">
            <strong title={fileName}>{fileName}</strong>
            <button type="button" disabled={busy || !ready} onClick={onContinue}>
              继续最近项目 →
            </button>
          </div>
        </section>
      )}
      <section aria-labelledby="home-tools-title">
        <h2 id="home-tools-title">可用工具</h2>
        <div className="site-grid">
          {tools.map(/* 转换 tools 中的每一项，生成Link 组件。 */ (tool) => (
            <Link
              key={tool.path}
              className="site-card home-tool"
              to={'/' + tool.path}
              aria-label={tool.label}
            >
              <h3>
                <ToolIcon name={tool.path} />
                {tool.label}
                <span aria-hidden="true">→</span>
              </h3>
              <p>{tool.description}</p>
              <p>{tool.output}</p>
            </Link>
          ))}
        </div>
      </section>
      <footer className="home-filing"><a href="https://beian.miit.gov.cn/" target="_blank" rel="noopener noreferrer">豫ICP备2026058251号-1</a></footer>
    </div>
  )
}

/** 根据当前路径选择对应的信息页。 */
export function InformationPage({ path }: { path: string }) {
  switch (path) {
    case '/help':
      return <HelpCenter />
    case '/services':
      if (import.meta.env.VITE_MEMBERSHIP_PREVIEW === '1') return <MembershipPage />
      return (
        <section className="site-page" aria-labelledby="services-title">
          <h1 id="services-title">增值服务</h1>
          <div className="site-grid">
            <section className="site-card">
              <h2>免费使用</h2>
              <ul>
                <li>数据清洗、统计、制图和考勤核对</li>
                <li>考勤异常批量补充、结果导出和本地备份</li>
              </ul>
              <p>
                <strong>免费</strong> · 免登录使用
              </p>
            </section>
            <section className="site-card">
              <h2>
                会员权益 <small>规划中</small>
              </h2>
              <ul>
                <li>批量处理独立文件</li>
                <li>保存并一键复用处理流程</li>
              </ul>
              <p>暂未开放购买</p>
            </section>
          </div>
        </section>
      )
    case '/support':
      return <SupportPage />
    case '/about':
    case '/about/local-data':
      return (
        <section className="site-page" aria-labelledby="about-title">
          <h1 id="about-title">关于 JX</h1>
          <p>JX TOOLS 用于数据清洗、统计、制图和考勤核对。</p>
          <dl className="site-card site-about">
            <div id="local-data">
              <dt>数据存放</dt>
              <dd>导入文件在本设备处理。项目和结果保存在当前浏览器。请用保存时的身份继续最近项目。共用此浏览器的人可以查看游客项目。清理浏览器数据或换设备前，请先下载备份。</dd>
            </div>
            <div>
              <dt>项目备份</dt>
              <dd>支持普通和加密项目包。更换设备前可先备份。</dd>
            </div>
          </dl>
          <Link className="text-link" to="/help">
            使用帮助 →
          </Link>
        </section>
      )
    default:
      return (
        <section className="site-page">
          <h1>页面未找到</h1>
          <Link className="text-link" to="/">
            返回首页
          </Link>
        </section>
      )
  }
}
