import { useId, useRef } from 'react'
import { createPortal } from 'react-dom'
import './record-type-help.css'

const groups = [
  {
    title: '实际出勤确认',
    rows: [
      ['确认出勤', '休息日实际上班且已有打卡；缺卡仍需处理。', '周日上班，09:00—18:00'],
      ['排休', '单位安排员工休息，或休息日有打卡但已核实未上班。按核实的时段填写，不占个人假期。', '单位通知下午停工，13:00—18:00'],
    ],
  },
  {
    title: '考勤补充记录',
    rows: [
      ['补卡', '漏打一次卡，补录核实后的真实时间。', '下班漏卡，补18:00'],
      ['请假', '已批准请假，不细分假别，计入一般请假。', '上午请假，09:00—12:00'],
      ['年假', '使用已批准的年假。', '全天年假，09:00—18:00'],
      ['调休', '使用已批准的调休。', '下午调休，13:00—18:00'],
      ['病假', '已核实或批准的病假。', '上午病假，09:00—12:00'],
      ['事假', '因个人事务请假。', '下午事假，13:00—18:00'],
      ['其他假', '其他假期，原因中写明假别。', '婚假，09:00—18:00'],
      ['因公外出', '因工作外出，与打卡重叠不重复计时。', '下午拜访客户，13:00—18:00'],
      ['旷工', '人工核实无故未出勤，缺卡不直接认定。', '下午旷工，13:00—18:00'],
      ['加班', '登记加班范围，仅统计有起止打卡依据的时长。', '下班后加班，18:00—20:00'],
    ],
  },
]

/** 在类型字段旁解释各记录类型的适用场景。 */
export function RecordTypeHelp() {
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  /** 关闭类型说明。 */
  const close = () => dialog.current?.close()
  return <>
    <button ref={trigger} type="button" className="record-type-help-trigger" aria-haspopup="dialog"
      onClick={/* 点击时，打开模态窗口。 */ () => dialog.current?.showModal()}>ⓘ 使用说明</button>
    {createPortal(
      <dialog ref={dialog} className="record-type-help-dialog" aria-labelledby={titleId}
        onClose={/* 窗口关闭后，将焦点移到目标控件。 */ event => { event.stopPropagation(); trigger.current?.focus({ preventScroll: true }) }}
        onCancel={/* 取消时，阻止当前事件继续冒泡。 */ event => event.stopPropagation()}
        onPointerDown={/* 按下指针时，阻止当前事件继续冒泡。 */ event => event.stopPropagation()} onClick={/* 点击时，阻止当前事件继续冒泡。 */ event => event.stopPropagation()}>
        <div className="record-type-help-frame">
          <header>
            <h2 id={titleId}>类型使用说明</h2>
            <button type="button" aria-label="关闭类型使用说明" onClick={close}>×</button>
          </header>
          <div className="record-type-help-body">
            <table>
              <colgroup><col className="record-type-help-name" /><col /><col className="record-type-help-example" /></colgroup>
              <thead><tr><th scope="col">类型</th><th scope="col">什么时候选</th><th scope="col">填写示例</th></tr></thead>
              {groups.map(/* 转换 groups 中的每一项，生成tbody 组件。 */ group => <tbody key={group.title}>
                <tr className="record-type-help-group"><th colSpan={3} scope="rowgroup">{group.title}</th></tr>
                {group.rows.map(/* 将每种补充记录的用途和实例对应到同一行。 */ ([type, use, example]) => <tr key={type}>
                  <th scope="row">{type}</th><td>{use}</td><td>{example}</td>
                </tr>)}
              </tbody>)}
            </table>
            <ol>
              <li>已有卡但未采用：点击上下班节点旁“修改”，选择真实卡点，无需重复补卡。</li>
              <li>示例按09:00—18:00、午休12:00—13:00编写；实际按当前规则和真实情况填写。</li>
              <li>确认出勤按现有半天口径确认范围，工时按采用的打卡计算；批量补卡开始、结束填同一时间，其他类型结束须晚于开始。</li>
            </ol>
          </div>
          <footer><button type="button" onClick={close}>知道了</button></footer>
        </div>
      </dialog>, document.body)}
  </>
}
