import { installAttendanceWindows } from '../attendance/attendanceWindows'
import '../attendance/window-layout.css'
import { openAttendanceHelp, openCleaningGuide, openStatisticsHelp } from '../attendance/AttendanceHelp'
import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import type { ToolDefinition } from '../tool-directory'
import { StatisticsTour } from '../statistics-guide/StatisticsTour'
import { CleaningTour } from '../cleaning/CleaningTour'
import { AttendanceTour } from '../attendance/AttendanceTour'
import { FirstVisitGuide, useFirstVisitGuide } from './FirstVisitGuide'

/** 组织工具页面的工作区、导航和使用引导。 */
export function ToolPage({
  tool,
  loaded,
  controls,
  children,
  ready = true,
  existing = false,
}: {
  tool: ToolDefinition
  loaded: boolean
  controls: ReactNode
  children: ReactNode
  ready?: boolean
  existing?: boolean
}) {
  const attendance = tool.path === 'attendance'
  useEffect(() => { if (attendance) return installAttendanceWindows() }, [attendance])
  const cleaning = tool.path === 'cleaning'
  const statistics = tool.path === 'statistics'
  const guide = useFirstVisitGuide(tool.path, !loaded && !attendance && !cleaning && !statistics)
  const guideButton = useRef<HTMLButtonElement>(null)
  const inlineGuide = guide.visible && !loaded
  const layout = [
    'project-layout',
    attendance && 'attendance-workspace',
    !loaded && 'project-first-entry',
    inlineGuide && 'with-tool-guide',
  ].filter(Boolean).join(' ')

  /** 关闭当前工具的使用引导。 */
  function closeGuide() {
    guide.setVisible(false)
    guideButton.current?.focus()
  }

  const guideCard = !statistics && !attendance && guide.visible && (
    <FirstVisitGuide
      id="tool-guide"
      title="使用指南"
      className={'card tool-guide' + (loaded ? ' tool-guide-popup' : '')}
      steps={tool.guide}
      onClose={closeGuide}
    />
  )

  return (
    <>
      <header className="tool-heading">
        <h1>{tool.label}</h1>
        <div className="tool-heading-actions">
          <span className="local-indicator" title="表格与项目保存在本设备">本地处理</span>
          <button
            ref={guideButton}
            type="button"
            className="secondary"
            aria-expanded={attendance || cleaning || statistics ? undefined : guide.visible}
            aria-haspopup={attendance || cleaning || statistics ? 'dialog' : undefined}
            aria-controls={!cleaning && guide.visible ? 'tool-guide' : undefined}
            onClick={/* 根据工作台模块打开相应使用帮助。 */ () => {
              if (attendance) openAttendanceHelp()
              else if (cleaning) openCleaningGuide()
              else if (statistics) openStatisticsHelp()
              else if (guide.visible) closeGuide()
              else guide.setVisible(true)
            }}
          >
            <span className="guide-symbol" aria-hidden="true">?</span>
            {attendance ? '使用帮助' : '使用指南'}
          </button>
        </div>
        {loaded && guideCard}
      </header>
      <section
        className={layout}
        aria-label="本地项目"
      >
        {attendance && !loaded && (
          <nav className="project-entry-steps" aria-label="考勤步骤">
            <ol>
              {tool.guide.map(/* 按当前工具的步骤顺序显示对应导航。 */ ([label], index) => (
                <li key={label} aria-current={index === 0 ? 'step' : undefined}>
                  <b>{index + 1}</b>{label}
                </li>
              ))}
            </ol>
          </nav>
        )}
        {attendance && <p className="mobile-note card">请在电脑端完成考勤。</p>}
        {controls}
        {inlineGuide && guideCard}
        {children}
      </section>
      {statistics && <StatisticsTour ready={ready} loaded={loaded} />}
      {cleaning && <CleaningTour ready={ready} loaded={loaded} />}
      {attendance && <AttendanceTour ready={ready} existing={existing} />}
    </>
  )
}
