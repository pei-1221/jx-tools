import { useRef } from 'react'
import './day-calculation-help.css'

import { dayMetricColumns, hourMetricColumns } from '../domain/attendance-workbench/report-metrics'

export function DayCalculationHelp({ kind = 'days' }: { kind?: 'days' | 'hours' }) {
  const metrics = (kind === 'days' ? dayMetricColumns : hourMetricColumns).slice(3)
  const title = kind === 'days' ? '天数计算说明' : '工时计算说明'
  const dialog = useRef<HTMLDialogElement>(null)
  const close = () => dialog.current?.close()
  return (
    <>
      <button type="button" className="secondary" aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}>
        计算说明
      </button>
      <dialog ref={dialog} className="attendance-days-help" aria-labelledby={kind + "-calculation-help-title"} role="dialog">
        <div className="attendance-days-help-frame">
          <header>
            <h2 id={kind + "-calculation-help-title"}>{title}</h2>
            <button type="button" className="secondary" aria-label={"关闭" + title} onClick={close}>×</button>
          </header>
          <div className="attendance-days-help-body">
            <table>
              <thead><tr><th scope="col">指标</th><th scope="col">计算方式</th></tr></thead>
              <tbody>{metrics.map(metric => (
                <tr key={metric.key}><th scope="row" className={'metric-heading ' + (metric.anomaly ? 'metric-anomaly' : metric.tier ? 'metric-tier-' + metric.tier + ' metric-help-level-' + metric.tier : '')}>{metric.label}</th><td>{kind === 'hours' && metric.key === 'rest' ? <strong>{metric.help}</strong> : metric.help}</td></tr>
              ))}</tbody>
            </table>
            {kind === 'days' ? <>
              <p>出勤＋休假＋休息＋登记旷工＋待确认＝本月自然日天数。每半天计0.5天，二级明细与一级不重复相加。</p>
              <p>四次打卡按上午、下午划分；两次打卡开启午休设置时按午休前后划分，否则按班次中点划分。</p>
              <p>待核对天数与待确认可能重合，不参与分类相加。</p>
            </> : <>
              <p>认可＋休假合计＋安排休息＋登记旷工＋未确认与应出勤比较；不一致时说明差额来源。休息日出勤会增加合计，工作日迟到早退可能减少合计，不能相互掩盖。</p>
              <p>每个父级等于直接下级之和，跨层不重复相加。按秒累计后显示两位小数，逐列显示值相加可能存在舍入差。</p>
              <p>天数按半天分类，工时保留真实时长，天数×日工时不强制等于真实工时；迟到、早退、有据加班单列，不参与一级分类相加。</p>
            </>}
          </div>
          <footer><button type="button" onClick={close}>知道了</button></footer>
        </div>
      </dialog>
    </>
  )
}
