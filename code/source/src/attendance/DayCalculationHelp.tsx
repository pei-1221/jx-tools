import { dayCalculationCopy } from './day-calculation-copy'
import { hourCalculationCopy } from './hour-calculation-copy'
import { useRef } from 'react'
import './day-calculation-help.css'

import { dayMetricColumns, hourMetricColumns } from '../domain/attendance-workbench/report-metrics'

/** 按当前报表展示天数或工时的字段口径。 */
export function DayCalculationHelp({ kind = 'days' }: { kind?: 'days' | 'hours' }) {
  const metrics = (kind === 'days' ? dayMetricColumns : hourMetricColumns).slice(3)
  const title = kind === 'days' ? '天数计算说明' : '工时计算说明'
  const dialog = useRef<HTMLDialogElement>(null)
  /** 关闭计算说明。 */
  const close = () => dialog.current?.close()
  return (
    <>
      <button type="button" className="secondary" aria-haspopup="dialog"
        onClick={/* 点击时，打开模态窗口。 */ () => dialog.current?.showModal()}>
        计算说明
      </button>
      <dialog ref={dialog} className={'attendance-days-help' + (kind === 'hours' ? ' attendance-hours-help' : ' attendance-day-scenarios')} aria-labelledby={kind + "-calculation-help-title"} role="dialog">
        <div className="attendance-days-help-frame">
          <header>
            <h2 id={kind + "-calculation-help-title"}>{title}</h2>
            <button type="button" className="secondary" aria-label={"关闭" + title} onClick={close}>×</button>
          </header>
          <div className="attendance-days-help-body">
            {kind === 'hours' && <p className="hours-help-example-context">示例按09:00—18:00、午休12:00—13:00编写，实际以当前规则和登记为准。</p>}
            <table>
              <thead><tr><th scope="col">指标</th><th scope="col">计算方式</th></tr></thead>
              <tbody>{metrics.map(/* 逐项展示天数指标的统计单位和口径。 */ metric => (
                <tr key={metric.key}><th scope="row" className={'metric-heading ' + (metric.anomaly ? 'metric-anomaly' : metric.tier ? 'metric-tier-' + metric.tier + ' metric-help-level-' + metric.tier : '')}>{metric.label}</th><td>{kind === 'hours' ? <>
                  {metric.key === 'rest' ? <strong>{hourCalculationCopy[metric.key]?.text ?? metric.help}</strong> : hourCalculationCopy[metric.key]?.text ?? metric.help}
                  {hourCalculationCopy[metric.key]?.example && <span className="hours-help-example">例：{hourCalculationCopy[metric.key].example}</span>}
                </> : <>
                  {dayCalculationCopy[metric.key]?.text ?? metric.help}
                  {dayCalculationCopy[metric.key]?.example && <span className="days-help-example">例：{dayCalculationCopy[metric.key].example}</span>}
                </>}</td></tr>
              ))}</tbody>
            </table>
            {kind === 'days' ? <>
              <p><strong>整月核对：出勤＋休假合计＋休息＋登记旷工＋待确认＝本月自然日天数。</strong>应出勤天数用于对照，不参与相加。</p>
              <p>合计已包含下级明细，请勿重复相加；迟到、早退次数及待核对天数不参与天数合计。</p>
              <p>天数按半天统计，工时按实际时长计算，出勤0.5天不一定等于日工时的一半。
              </p><p>四次打卡按上午、下午划分；两次打卡开启午休时按午休前后划分，否则按班次中点划分。休假、外出、旷工需完整覆盖半天；混合或部分覆盖不能明确归类时，保留待确认。</p>
            </> : <>
              <p>认可、休假、安排休息、登记旷工、未确认的合计与应出勤比较，差额原因见“说明”。</p>
              <p>合计已包含下级明细，请勿重复相加；迟到、早退、加班单独统计。</p>
              <p>天数按半天统计，工时按实际时长计算，两者不一定能直接换算。显示值可能有小数舍入差异。</p>
            </>}
          </div>
          <footer><button type="button" onClick={close}>知道了</button></footer>
        </div>
      </dialog>
    </>
  )
}
