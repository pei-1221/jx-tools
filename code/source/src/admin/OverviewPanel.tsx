import { moduleNames } from '../operations/client'
import type { Overview } from './Admin'

type Props = { overview: Overview; module: string; owner: boolean; busy: boolean; onStatus: (id: string, status: string) => void }
const stages: Record<string, string> = { import: '导入考勤', rules: '确认规则', review: '核对与补充', export: '导出报表' }
/** 把比率格式化为概览中的展示值。 */
const rate = (success: number, failures: number) => success + failures ? `${(100 * success / (success + failures)).toFixed(1)}%` : '—'

/** 汇总展示当前授权范围内的使用与流程指标。 */
export function OverviewPanel({ overview, module, owner, busy, onStatus }: Props) {
  const integrated = overview.modules.some(/* 检查是否存在满足“integrated”的记录。 */ item => item.integrated)
  const attendance = module === 'attendance' && integrated
  return <>
    <div className="jx-admin-cards">{[
      ['使用设备', overview.devices], ['新设备 / 回访设备', `${overview.newDevices} / ${overview.returningDevices}`],
      ['操作次数', overview.operations], ['成功率', rate(overview.success, overview.failures)],
      ['导出设备', overview.exports], ['失败 / 取消', `${overview.failures} / ${overview.cancelled}`],
    ].map(/* 为已接入指标显示数值，未接入保留空占位以区别真实零值。 */ ([label, value]) => <section key={label}><span>{label}</span><strong>{integrated ? value : '—'}</strong></section>)}</div>
    {module === 'all' && <section className="jx-admin-panel"><h2>各模块主要指标</h2><div className="jx-admin-table"><table>
      <thead><tr>{['模块', '接入状态', '使用设备', '操作次数', '成功率', '导出设备', '失败 / 取消'].map(/* 按概览定义的顺序显示模块统计列名。 */ label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{overview.modules.map(/* 逐个模块展示使用量和状态，保留未接入的明示。 */ item => <tr key={item.id}>
        <td>{moduleNames[item.id]}</td><td>{item.integrated ? item.enabled ? '采集中' : '暂停采集' : '未接入'}</td>
        <td>{item.integrated ? item.devices : '—'}</td><td>{item.integrated ? item.operations : '—'}</td>
        <td>{item.integrated ? rate(item.success, item.failures) : '—'}</td><td>{item.integrated ? item.exports : '—'}</td>
        <td>{item.integrated ? `${item.failures} / ${item.cancelled}` : '—'}</td>
      </tr>)}</tbody>
    </table></div>{!overview.modules.length && <p className="jx-admin-empty">暂无授权模块</p>}</section>}
    {module !== 'all' && !integrated && <section className="jx-admin-panel"><h2>{moduleNames[module]}</h2><p className="jx-admin-muted">尚未接入统计</p></section>}
    {attendance && <section className="jx-admin-panel"><h2>考勤使用流程</h2><div className="jx-admin-flow">{overview.stages.map(/* 按操作阶段展示流程中的采集数。 */ item => <div key={item.stage}><span>{stages[item.stage]}</span><strong>{item.count}</strong><meter min={0} max={Math.max(1, ...overview.stages.map(/* 转换 stages 中的每一项，取出数量。 */ s => s.count))} value={item.count}/></div>)}</div><p className="jx-admin-muted">本期开始的流程：{overview.flowStarts}；其中已导出：{overview.flowCompleted}。各步骤按流程去重，允许跨期导入。</p></section>}
    {integrated && <section className="jx-admin-panel"><h2>统计口径</h2><p>使用设备按浏览器标识去重，不代表实际人数；全部模块仅汇总授权范围，并跨模块去重。</p><p>成功率 = 成功 ÷（成功 + 失败），取消不计入分母。离线版本不参与统计。</p>{attendance && <p>考勤按月使用，回访请结合完整考勤周期观察。</p>}<p>版本：{overview.versions.join('、') || '暂无数据'}</p></section>}
    {attendance && <section className="jx-admin-panel"><h2>优先改善</h2>{!overview.suggestions.length && <p className="jx-admin-muted">{overview.insufficient ? '数据不足，先观察一个完整考勤周期。' : '本期暂无触发改善规则的问题。'}</p>}{overview.suggestions.map(/* 转换 suggestions 中的每一项，生成可展开的明细。 */ item => <details className="jx-admin-suggestion" key={item.id}><summary><strong>{item.title}</strong><span>{item.certainty} · {item.status}</span></summary><p>依据：{item.evidence}</p><p>建议：{item.action}</p><p>验证指标：{item.metric}</p>{owner && <label>处理状态<select disabled={busy} value={item.status} onChange={/* 输入或选择改变时，接收验收组件发出的处理状态回调。 */ event => onStatus(item.id, event.target.value)}>{['待处理', '处理中', '待验证', '已完成'].map(/* 列出允许的工单处理状态供更新。 */ value => <option key={value}>{value}</option>)}</select></label>}</details>)}</section>}
  </>
}
