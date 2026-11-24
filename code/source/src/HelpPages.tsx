import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { openAttendanceHelp, openCleaningGuide } from './attendance/AttendanceHelp'
import { guides, type Guide } from './help-admin/guides'
import { refreshPublishedHelp, usePublishedHelp } from './help-admin/published-help'
import type { HelpDocument } from './help-admin/model'
import { UsageSetting } from './operations/UsageSetting'
import { GuideSteps, homeGuide } from './project-ui/FirstVisitGuide'
import { tools } from './tool-directory'

const topics = [...tools, { path: 'backup', label: '备份与恢复' }]
const featuredIds = ['import', 'formats', 'bulk', 'export']
const supportEmail = '526947468@qq.com'
const mailTemplate = '我在使用：\n操作到这一步：\n我遇到的问题或建议：'
const mailLink = 'mailto:' + supportEmail + '?subject=' + encodeURIComponent('JX TOOLS 使用反馈') + '&body=' + encodeURIComponent(mailTemplate.replaceAll('\n', '\r\n'))

/** 按稳定标识打开共用阅读器，标题取自当前发布版本。 */
function ArticleRow({ article, guide = 'attendance' }: { guide?: Guide; article: HelpDocument['articles'][number] }) {
  return <button type="button" className="help-article-row"
    onClick={/* 直接定位所选问题。 */ () => guide === 'cleaning' ? openCleaningGuide(article.id) : openAttendanceHelp(article.id)}>
    {article.title}<span aria-hidden="true">›</span>
  </button>
}

/** 列出常查问题，并保留编辑器发布的完整分类、文章及排序。 */
function GuideDirectory({ guide }: { guide: Guide }) {
  const published = usePublishedHelp(guide)
  const doc = published?.document ?? guides[guide].document
  useEffect(/* 进入考勤目录时获取最新发布的帮助。 */ () => { void refreshPublishedHelp(guide) }, [guide])
  const articlesById = new Map(doc.articles.map(/* 以标识定位编辑器发布的文章。 */ article => [article.id, article]))
  const orderedIds = new Set([...(guide === 'attendance' ? featuredIds : []), ...articlesById.keys()])
  const featured = Array.from(orderedIds)
    .map(/* 首先取常查文章，其余按发布顺序补足。 */ id => articlesById.get(id))
    .filter(/* 忽略已经删除的文章。 */ article => article !== undefined)
    .slice(0, featuredIds.length)
  return <>
    {doc.categories.filter(/* 场景入口沿用当前发布的章名与排序。 */ category => category.id === 'chapter-8').map(/* 把两个最常遇到的实例放在列表顶部。 */ category => {
      const cases = doc.articles.filter(/* 只显示该章当前仍在发布的案例。 */ item => item.categoryId === category.id)
      return <section className="case-directory" key={category.id}><h3>{category.title}</h3>
        {cases.slice(0, 2).map(/* 打开用户选中的典型场景。 */ item => <ArticleRow guide={guide} key={item.id} article={item} />)}
        {cases.length > 2 && <details className="help-detail"><summary>更多考勤场景（{cases.length - 2}）</summary>
          {cases.slice(2).map(/* 其余问题按同一章节顺序展示。 */ item => <ArticleRow guide={guide} key={item.id} article={item} />)}
        </details>}
      </section>
    })}
    {featured.map(/* 目录标题和阅读器使用同一篇文章。 */ article => <ArticleRow guide={guide} key={article.id} article={article} />)}
    <details className="help-detail">
      <summary>按章节查看全部问题</summary>
      {doc.categories.map(/* 按发布顺序显示各章节和所含问题。 */ category =>
        <section key={category.id} className="help-chapter"><h3>{category.title}</h3>
          {doc.articles.filter(/* 仅展示本章文章。 */ article => article.categoryId === category.id)
            .map(/* 按发布顺序创建问题入口。 */ article => <ArticleRow guide={guide} key={article.id} article={article} />)}
        </section>)}
    </details>
  </>
}

/** 提供已有的首页引导、备份恢复及容量限制说明。 */
function BackupDirectory() {
  return <div className="help-detail-group">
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
    <details><summary>第一次使用工具箱</summary><GuideSteps steps={homeGuide} /></details>
  </div>
}

/** 按工具浏览帮助；手机改用选择框以便为文章留出阅读宽度。 */
export function HelpCenter() {
  const [section, select] = useState('attendance')
  const tool = tools.find(/* 定位当前选中的工具。 */ entry => entry.path === section)
  const title = tool?.label ?? '备份与恢复'
  return <section className="site-page jx-help-page" aria-labelledby="help-title">
    <h1 id="help-title">帮助中心</h1>
    <div className="help-columns">
      <nav className="help-tools" aria-label="帮助分类">
        {topics.map(/* 显示分类并标记当前项。 */ topic =>
          <button type="button" key={topic.path} aria-current={topic.path === section ? 'true' : undefined}
            onClick={/* 切换到所选分类。 */ () => select(topic.path)}>{topic.label}</button>)}
      </nav>
      <select className="help-tool-select" aria-label="帮助分类" value={section}
        onChange={/* 在窄屏上切换帮助分类。 */ event => select(event.target.value)}>
        {topics.map(/* 为每个分类提供一个选项。 */ topic => <option key={topic.path} value={topic.path}>{topic.label}</option>)}
      </select>
      <section className="help-reading" key={section} aria-label={title}>
        <div className="help-reading-head"><h2>{title}</h2>
          {tool && <Link className="help-outline" to={'/' + tool.path}>打开{section === 'attendance' ? '考勤工具' : tool.label}</Link>}
        </div>
        {section === 'attendance' || section === 'cleaning' ? <GuideDirectory guide={section} /> : tool ?
          <div className="help-detail-group">
            <details open><summary>如何使用{tool.label}？</summary><GuideSteps steps={tool.guide} /></details>
            <details><summary>如何备份项目或换设备？</summary><p>在首页点击「备份项目」并保存项目包。在新设备打开首页，点击「恢复项目」并选择该文件。</p></details>
          </div> : <BackupDirectory />}
        <Link className="help-feedback-link" to="/support">找不到答案？去反馈 <span aria-hidden="true">→</span></Link>
      </section>
    </div>
  </section>
}

/** 打开预填草稿或复制信息，由用户在自己的邮箱中确认发送。 */
export function SupportPage() {
  const [status, setStatus] = useState('')
  /** 权限受限时提示选中页面上的邮箱或模板手动复制。 */
  async function copy(value: string, name: string) {
    try {
      await navigator.clipboard.writeText(value)
      setStatus(name + '已复制')
    } catch {
      setStatus('请选中' + name + '文字，手动复制。')
    }
  }
  return <section className="site-page jx-support-page" aria-labelledby="support-title">
    <h1 id="support-title">支持与反馈</h1>
    <section className="mail-card"><h2>反馈邮箱</h2>
      <p className="mail-address">{supportEmail}</p>
      <div className="mail-actions"><button type="button" className="mail-primary" onClick={/* 将邮箱复制到剪贴板。 */ () => void copy(supportEmail, '邮箱')}>复制邮箱</button>
        <a className="help-outline" href={mailLink}>用本机邮箱写信</a>
      </div>
    </section>
    <section className="mail-card"><div className="mail-heading"><h2>邮件参考</h2>
      <button type="button" className="mail-copy" onClick={/* 将三行参考内容复制到剪贴板。 */ () => void copy(mailTemplate, '模板')}>复制模板</button></div>
      <p className="mail-template">{mailTemplate}</p>
      <p className="mail-note">请用虚构姓名举例，无需发送员工考勤原表。</p>
    </section>
    <p className="mail-status" role="status">{status}</p>
    <details className="usage-disclosure"><summary>匿名使用统计设置</summary><UsageSetting /></details>
  </section>
}
