import { useState } from 'react'
import type {
  AttendanceWorkspace,
  Rules,
} from '../domain/attendance-workbench/types'
import { defaultWorkspace } from '../domain/attendance-workbench/types'
import { plannedAttendance } from '../domain/attendance-workbench/calendar'
import { hours } from '../domain/attendance-workbench/time'
import { RuleCalendar } from './RuleCalendar'
import { RuleSchedule } from './RuleSchedule'
import { RuleAdvanced } from './RuleAdvanced'
/** 组织班次、日历与高级规则的编辑和确认。 */
export function RuleEditor({
  workspace,
  month,
  disabled,
  saving,
  calculateBlocked = false,
  onChange,
  onCalculate,
  onBack,
}: {
  workspace: AttendanceWorkspace
  month: string
  disabled: boolean
  saving: boolean
  calculateBlocked?: boolean
  onChange: (w: AttendanceWorkspace) => void
  onCalculate: () => Promise<void>
  onBack: () => void
}) {
  const r = workspace.rules,
    patch = /* 只合并本次更改的考勤规则字段，保留其他工作区配置。 */ (p: Partial<Rules>) =>
      onChange({ ...workspace, rules: { ...r, ...p } })
  const [failure, setFailure] = useState(''),
    [calculating, setCalculating] = useState(false)
  let plan
  let error = ''
  try {
    plan = plannedAttendance(r, month)
  } catch (c) {
    error = c instanceof Error ? c.message : '请检查规则。'
  }
  return (
    <fieldset className="rule-layout" disabled={disabled || calculating}>
      <legend className="sr-only">确认考勤规则</legend>
      <div className="rule-left">
        <RuleSchedule rules={r} onChange={/* 把本字段的编辑合并到当前考勤规则，保留其他设置。 */ (rules) => patch(rules)} />
        <RuleCalendar
          rules={r}
          month={month}
          onChange={/* 把本字段的编辑合并到当前考勤规则，保留其他设置。 */ (rules) => patch(rules)}
        />
        <RuleAdvanced rules={r} onChange={patch} />
      </div>
      <aside className="rule-summary-column">
        <section className="card rule-card">
          <div className="rule-section-heading">
            <h2>本月规则摘要</h2>
            <button
              type="button"
              className="review-view-link"
              onClick={/* 点击时，将局部修改合并到当前规则。 */ () => patch(defaultWorkspace(r.mode === 'four').rules)}
            >
              恢复默认
            </button>
          </div>
          <div className="rule-summary-big">
            <strong>{plan ? hours(plan.dailySeconds) : '—'}</strong> 小时 /
            工作日
          </div>
          <dl>
            <div>
              <dt>打卡方式</dt>
              <dd>
                {r.mode === 'four' ? '上午、下午各2次' : '全天上班、下班各1次'}
              </dd>
            </div>
            <div>
              <dt>{r.mode === 'four' ? '上午班次' : '全天班次'}</dt>
              <dd>
                {r.points[0].scheduled}—
                {r.points[r.mode === 'four' ? 1 : 3].scheduled}
              </dd>
            </div>
            {r.mode === 'four' && (
              <div>
                <dt>下午班次</dt>
                <dd>
                  {r.points[2].scheduled}—{r.points[3].scheduled}
                </dd>
              </div>
            )}
            {r.mode === 'two' && r.lunch?.enabled && <div>
              <dt>午休</dt><dd>{r.lunch.start}—{r.lunch.end}</dd>
            </div>}
            <div>
              <dt>本月工作日 / 休息日</dt>
              <dd>
                {plan
                  ? `${plan.workDays} 天 / ${plan.restDays} 天`
                  : '请检查规则'}
              </dd>
            </div>
          </dl>
          <div className="rule-expected">
            每人计划应出勤{' '}
            <strong>{plan ? hours(plan.expectedSeconds) : '—'} h</strong>
          </div>
          <p className="rule-help">计划时长不代表实际出勤或薪资。</p>
          <ul>
            <li>缺卡时段待核对，完整时段保留。</li>
            <li>因公外出计入认可工作，休假单列。</li>
            <li>休息日有卡须人工审核。</li>
          </ul>
          {(error || failure) && (
            <p className="rule-error" role="alert">
              {error || failure} 如涉及取卡窗口，请展开“取卡设置”检查。
            </p>
          )}
          <div className="rule-action-bar">
            <div className="review-export-actions">
              <button type="button" className="secondary" onClick={onBack}>
                返回导入
              </button>
              <button
                type="button"
                disabled={disabled || saving || calculating || calculateBlocked || !!error}
                onClick={/* 点击时，更新失败为“”，更新calculating为真。 */ async () => {
                  setFailure('')
                  setCalculating(true)
                  try {
                    await onCalculate()
                  } catch (c) {
                    setFailure(
                      c instanceof Error ? c.message : '计算保存失败，请重试。'
                    )
                  } finally {
                    setCalculating(false)
                  }
                }}
              >
                {calculating ? '正在计算…' : '确认规则，开始核对 →'}
              </button>
            </div>
            {saving && <small role="status">正在保存规则…</small>}
          </div>
        </section>
      </aside>
    </fieldset>
  )
}
