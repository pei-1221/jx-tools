import { useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { TourOverlay } from '../attendance/AttendanceTour'
import type { TourStep } from '../attendance/tour-steps'

const seenKey = 'jx:cleaning-tour:v1'
let seenInSession = false
const entry = '.project-import-zone button'
const header = '.jq-col'
const editorAction = '.jq-editor-actions button:last-child'
const exportControls = '.jq-workbench .export-controls'
const steps: TourStep[] = [
  { target: entry, title: '导入表格', text: '点「选择文件」，打开 XLSX、XLS 或 CSV。导入后继续核对工作表。' },
  { target: '.project-header-picker', title: '核对工作表和表头行', text: '在「工作表」选择要处理的表，再用「表头行」指定字段名所在的行。' },
  { target: header, title: '点表头，处理这一列', text: '点击列名或右侧箭头，打开这一列的筛选、文本整理等工具。' },
  { target: '.jq-tools', title: '在顶部处理多列或整表', text: '合并列、分组汇总在这里。整行或整列的操作可从「行处理」「列处理」打开。' },
  { target: editorAction, title: '核对变化，再应用', text: '蓝色单元格是本次改动。悬停可对比原值与结果，确认后点「应用」。' },
  { target: exportControls, title: '导出清洗结果', text: '选择 XLSX 或 CSV，再点右侧导出按钮。需要调整时，可从「步骤」查看已应用的操作。' },
]

/** 存储不可用时，在本次会话中仍可记住跳过和完成。 */
function hasSeen() {
  try { return seenInSession || localStorage.getItem(seenKey) === 'seen' }
  catch { return seenInSession }
}

/** 根据页面上实际存在的控件选择提示，编辑期间不会代用户执行工具。 */
function scene() {
  const action = document.querySelector(editorAction)
  return {
    hidden: !!document.querySelector('dialog[open], .project-layout [aria-expanded="true"], .project-tools-panel[open], .project-layout [role="dialog"]'),
    editor: action ? action.textContent === '应用' ? 'apply' : 'preview' : '',
    hasHeaderPicker: !!document.querySelector('.project-header-picker'),
    firstColumn: document.querySelector(header)?.textContent?.trim() ?? '',
  }
}

/** 六步指引跟随实际导入、打开工具及预览状态；翻页本身只改变指引。 */
export function CleaningTour({ ready, loaded }: { ready: boolean; loaded: boolean }) {
  const [index, setIndex] = useState<number | null>(/* 根据已读状态决定是否开始指引。 */ () => hasSeen() ? null : 0)
  const [view, setView] = useState(scene)
  const { search } = useLocation()
  const navigate = useNavigate()

  useEffect(/* 在工作台就绪后跟踪实际打开的控件。 */ () => {
    if (!ready) return
    let frame = 0
    let previousEditor = scene().editor
    /** 等界面提交后再定位控件，菜单打开时让出操作空间。 */
    function sync() {
      frame = 0
      const next = scene()
      setView(/* 仅在指引依赖的页面状态有变化时更新。 */ old => old.hidden === next.hidden && old.editor === next.editor && old.hasHeaderPicker === next.hasHeaderPicker && old.firstColumn === next.firstColumn ? old : next)
      const opened = !previousEditor && !!next.editor
      previousEditor = next.editor
      setIndex(/* 打开清洗工具时切到预览指导。 */ i => {
        if (i === null) return null
        if (opened) return 4
        return i
      })
    }
    const schedule = /* 将连续界面变动合并到下一帧。 */ () => { if (!frame) frame = requestAnimationFrame(sync) }
    const observer = new MutationObserver(schedule)
    observer.observe(document.querySelector('.app-frame') ?? document.body, {
      childList: true, subtree: true, attributes: true, attributeFilter: ['open', 'aria-expanded', 'disabled'],
    })
    // 帮助弹窗通过 portal 挂在工作台之外。
    const help = document.querySelector('.attendance-help')
    if (help) observer.observe(help, { attributes: true, attributeFilter: ['open'] })
    /** 根据文件及编辑状态重新开始指引。 */
    function replay() { setIndex(loaded ? scene().editor ? 4 : 1 : 0); schedule() }
    /** 只有保存成功才自动进入导出提示；取消时继续引导用户选择预览。 */
    function applied() { setIndex(/* 预览步骤保存成功后前往导出。 */ i => i === 4 ? 5 : i) }
    window.addEventListener('jx-cleaning-applied', applied)
    window.addEventListener('jx-cleaning-tour', replay)
    if (new URLSearchParams(search).get('guide') === 'cleaning') {
      replay()
      void navigate('/cleaning', { replace: true })
    } else if (loaded) setIndex(/* 导入完成后引导核对表头。 */ i => i === 0 ? 1 : i)
    sync()
    return /* 卸载时停止观察并释放指引监听。 */ () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener('jx-cleaning-applied', applied)
      window.removeEventListener('jx-cleaning-tour', replay)
    }
  }, [ready, loaded, search, navigate])

  const currentSteps = useMemo(/* 根据当前工作表和操作状态调整每步提示。 */ () => {
    const current = steps.slice()
    if (loaded) current[0] = { target: '.project-source-actions > button', title: '导入表格', text: '当前文件已打开。要处理另一份表格，可点「更换文件」。' }
    if (!view.hasHeaderPicker) current[1] = { target: '.project-source-version', title: '核对当前数据', text: '在这里查看或选择本次清洗使用的数据。' }
    if (view.firstColumn) current[2] = { ...steps[2], text: '点「' + view.firstColumn + '」或右侧箭头，打开这一列的筛选、文本整理等工具。' }
    if (!view.editor) current[4] = { target: header, title: '先试一次预览', text: '点表头，选「文本整理 → 空格处理 → 删除全部空格」，即可预览这一列的变化。' }
    if (view.editor === 'preview') current[4] = { target: editorAction, title: '先预览处理结果', text: '设置条件后点「预览」，核对结果再决定是否应用。' }
    return current
  }, [loaded, view.hasHeaderPicker, view.firstColumn, view.editor])

  /** 关闭指引并保存已读状态。 */
  function close() {
    seenInSession = true
    try { localStorage.setItem(seenKey, 'seen') } catch { /* 保留会话记忆。 */ }
    setIndex(null)
  }
  if (!ready || index === null || view.hidden || (!loaded && index > 0) || (index === 5 && view.editor)) return null
  return <TourOverlay cleaning tour={{ steps: currentSteps, index }} onIndex={setIndex} onClose={close}
    nextLabel={index === 0 && !loaded ? '去选择文件' : undefined} />
}
