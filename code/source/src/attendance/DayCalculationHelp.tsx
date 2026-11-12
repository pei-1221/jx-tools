import { useRef } from 'react'
import './day-calculation-help.css'

const metrics = [
  ['应出勤天数', '按考勤规则中的工作日历累计，工作日计1天，休息日计0天；具体日期设置优先。人工休息、请假、因公外出不改变本列。'],
  ['出勤天数', '已确认出勤每半天计0.5天，包含因公外出。休息日确认因公外出也会计入，因此可能超过应出勤天数。'],
  ['休假合计天数', '一般请假、年假、调休、病假、事假、其他假六项之和。'],
  ['一般请假天数', '“请假”记录完整覆盖半天计0.5天。'],
  ['年假天数', '“年假”记录完整覆盖半天计0.5天。'],
  ['调休天数', '“调休”记录完整覆盖半天计0.5天。'],
  ['病假天数', '“病假”记录完整覆盖半天计0.5天。'],
  ['事假天数', '“事假”记录完整覆盖半天计0.5天。'],
  ['其他假天数', '“其他假”记录完整覆盖半天计0.5天。'],
  ['因公外出天数', '因公外出完整覆盖半天计0.5天，已包含在出勤天数中。'],
  ['登记旷工天数', '人工登记“旷工”，完整覆盖半天计0.5天；缺卡不会自动认定为旷工。'],
  ['休息天数', '按工作日历或该员工的人工休息安排，整半天无需出勤计0.5天。'],
  ['待确认半天数', '同一半天内混合安排、只覆盖部分时间或存在未解决的核对问题，无法明确归类时，每半天记1个。该半天暂不计入出勤、休假等分类。'],
  ['待核对天数', '当天存在待核对事项记1天；同一天多个问题只记一次。'],
] as const

export function DayCalculationHelp() {
  const dialog = useRef<HTMLDialogElement>(null)
  const close = () => dialog.current?.close()
  return (
    <>
      <button type="button" className="secondary" aria-haspopup="dialog"
        onClick={() => dialog.current?.showModal()}>
        计算说明
      </button>
      <dialog ref={dialog} className="attendance-days-help" aria-labelledby="attendance-days-help-title">
        <div className="attendance-days-help-frame">
          <header>
            <h2 id="attendance-days-help-title">天数计算说明</h2>
            <button type="button" className="secondary" aria-label="关闭天数计算说明" onClick={close}>×</button>
          </header>
          <div className="attendance-days-help-body">
            <table>
              <thead><tr><th scope="col">指标</th><th scope="col">计算方式</th></tr></thead>
              <tbody>{metrics.map(([name, description]) => (
                <tr key={name}><th scope="row">{name}</th><td>{description}</td></tr>
              ))}</tbody>
            </table>
            <p>四次打卡按上午、下午划分；两次打卡开启“工时不计午休”时按午休前后划分，否则按上下班时间的中点划分。每个完整半天均计0.5天，不按小时折算。</p>
            <p>因公外出已包含在出勤中，各类假期已包含在休假合计中，不能重复相加。</p>
            <p>待确认半天数与待核对天数可能涉及同一天，不能直接相加。</p>
          </div>
          <footer><button type="button" onClick={close}>知道了</button></footer>
        </div>
      </dialog>
    </>
  )
}
