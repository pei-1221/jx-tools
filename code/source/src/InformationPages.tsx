import { openAttendanceHelp } from './attendance/AttendanceHelp'
import { openFeedback } from './operations/client'
import { UsageSetting } from './operations/UsageSetting'
import { useRef } from 'react'
import { Link } from 'react-router-dom'
import { ToolIcon } from './ToolIcon'
import { tools } from './tool-directory'
import {
  FirstVisitGuide,
  GuideSteps,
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
    </div>
  )
}

/** 根据当前路径选择对应的信息页。 */
export function InformationPage({ path }: { path: string }) {
  switch (path) {
    case '/help':
      return (
        <section className="site-page" aria-labelledby="help-title">
          <h1 id="help-title">帮助中心</h1>
          <div className="site-card site-guides">
            <details>
              <summary>首页新手引导</summary>
              <GuideSteps steps={homeGuide} />
            </details>
            {tools.map(/* 转换 tools 中的每一项，生成可展开的明细。 */ (tool) => (
              <details key={tool.path} open={tool.path === 'cleaning' ? true : undefined}>
                <summary>{tool.label}</summary>
                <GuideSteps steps={tool.guide} />
                {tool.path === 'attendance' && <><button className="text-link" type="button" onClick={openAttendanceHelp}>考勤使用帮助 →</button><Link className="text-link" to="/attendance?guide=attendance">新手指引 →</Link></>}
                <Link className="text-link" to={'/' + tool.path}>
                  打开工具 →
                </Link>
              </details>
            ))}
            <details>
              <summary>项目备份与恢复</summary>
              <p>
                V4 项目包包含原始文件、数据版本、配置、结果和清洗核对记录。各模块独立导入，选择「用于其他工具」后才共享数据版本。
              </p>
              <p>V4 备份需使用 V41 或更新版本恢复。旧备份不含核对记录，恢复后需重新核对。升级后请关闭旧版页面，避免并行编辑同一项目。加密仅保护备份文件，恢复后的项目保存在本机浏览器。</p>
            </details>
            <details>
              <summary>文件容量与安全导出</summary>
              <p>表格文件上限 50 MiB，每表最多 10 万条数据行（另加表头）、256 列，每文件最多 13 张表；各表范围合计最多 200 万单元格。单元格文本最多 32,767 字符，XLSX 解压内容最多 200 MiB，备份恢复文件最多 256 MiB。</p>
              <p>以上是独立上限，不代表可以同时满载。处理可取消，60 秒超时会自动终止；超限时不截断数据。旧项目可以尝试备份，超限旧包需使用保留的旧版恢复。</p>
              <p>CSV 中的公式型文本可能被 Excel/WPS 当作公式。遇到这类文本时，请切换为 XLSX 导出以保留原值。</p>
              <p>
                在清理浏览器数据或更换设备前，请下载项目包。恢复时选取普通或加密项目包，加密包需要原密码。
              </p>
            </details>
          </div>
        </section>
      )
    case '/services':
      return (
        <section className="site-page" aria-labelledby="services-title">
          <h1 id="services-title">增值服务</h1>
          <div className="site-grid">
            <section className="site-card">
              <h2>免费使用</h2>
              <ul>
                <li>基础工具、单次处理与预览</li>
                <li>基础导出与本地项目备份恢复</li>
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
              <p>价格待确认</p>
            </section>
          </div>
          <p className="site-note">会员权益以正式上线内容为准。</p>
        </section>
      )
    case '/support':
      return (
        <section className="site-page" aria-labelledby="support-title">
          <h1 id="support-title">支持与反馈</h1>
          <div className="site-card site-support">
            <div>
              <h2>提交反馈</h2>
              <p>报告使用问题或提出改进建议。</p>
            </div>
            <button onClick={/* 点击时，通知页面打开反馈表单。 */ ()=>openFeedback()}>提交反馈</button>
          </div>
          <div className="site-card site-support">
            <div>
              <h2>联系支持</h2>
              <p>通过邮件寻求人工协助。</p>
            </div>
            <span>渠道待接入</span>
          </div>
          <div className="site-card"><UsageSetting /></div>
          <p className="site-note">
            反馈时请使用脱敏示例。
            <Link className="text-link" to="/help">
              查看使用帮助 →
            </Link>
          </p>
        </section>
      )
    case '/about':
    case '/about/local-data':
      return (
        <section className="site-page" aria-labelledby="about-title">
          <h1 id="about-title">关于 JX</h1>
          <p>JX TOOLS 用于数据清洗、统计、制图和考勤核对。</p>
          <dl className="site-card site-about">
            <div>
              <dt>当前版本</dt>
              <dd>V41 安全修复候选版</dd>
            </div>
            <div id="local-data">
              <dt>数据存放</dt>
              <dd>原始文件、处理结果和项目保存在本设备。开启匿名使用统计后，仅发送使用步骤、耗时及结果，不发送表格内容；在线反馈仅发送主动填写的内容和页面上下文。可在支持与反馈中关闭统计。</dd>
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
