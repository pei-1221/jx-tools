import type { Rules } from '../domain/attendance-workbench/types'
import { RuleTime } from './RuleSchedule'
/** 编辑取卡窗口等高级考勤规则。 */
export function RuleAdvanced({
  rules: r,
  onChange: patch,
}: {
  rules: Rules
  onChange: (patch: Partial<Rules>) => void
}) {
  /** 为指定窗口边界提供编辑控件。 */
  const windowPoint = (index: number, field: 'from' | 'to', value: string) =>
    patch({
      points: r.points.map(/* 转换 points 中的每一项，按i等于索引选择对应结果。 */ (p, i) =>
        i === index ? { ...p, [field]: value } : p
      ) as Rules['points'],
    })
  return (
    <>
      <details className="card rule-advanced">
        <summary>
          取卡设置{' '}
          <span>
            {r.mode === 'four'
              ? `中午间隔 ${r.gapMinutes} 分钟`
              : '上班最早，下班最晚'}{' '}
            · 可展开调整⌄
          </span>
        </summary>
        <div className="rule-advanced-body">
          <div className="rule-window-grid">
            <div>
              <h3>{r.mode === 'four' ? '上午上班' : '上班'} · 取最早一次</h3>
              <div className="rule-field-grid">
                <RuleTime
                  label="上班取卡窗口起"
                  value={r.points[0].from}
                  onChange={/* 输入或选择改变时，为指定窗口边界提供编辑控件。 */ (v) => windowPoint(0, 'from', v)}
                />
                <RuleTime
                  label="上班取卡窗口止"
                  value={r.points[0].to}
                  onChange={/* 输入或选择改变时，为指定窗口边界提供编辑控件。 */ (v) => windowPoint(0, 'to', v)}
                />
              </div>
            </div>
            {r.mode === 'four' && (
              <div>
                <h3>中午两次 · 仅限此窗口</h3>
                <div className="rule-field-grid">
                  <RuleTime
                    label="中午取卡窗口起"
                    value={r.noonFrom}
                    onChange={/* 把本字段的编辑合并到当前考勤规则，保留其他设置。 */ (v) => patch({ noonFrom: v })}
                  />
                  <RuleTime
                    label="中午取卡窗口止"
                    value={r.noonTo}
                    onChange={/* 把本字段的编辑合并到当前考勤规则，保留其他设置。 */ (v) => patch({ noonTo: v })}
                  />
                </div>
              </div>
            )}
            <div>
              <h3>{r.mode === 'four' ? '下午下班' : '下班'} · 取最晚一次</h3>
              <div className="rule-field-grid">
                <RuleTime
                  label="下班取卡窗口起"
                  value={r.points[3].from}
                  onChange={/* 输入或选择改变时，为指定窗口边界提供编辑控件。 */ (v) => windowPoint(3, 'from', v)}
                />
                <RuleTime
                  label="下班取卡窗口止"
                  value={r.points[3].to}
                  onChange={/* 输入或选择改变时，为指定窗口边界提供编辑控件。 */ (v) => windowPoint(3, 'to', v)}
                />
              </div>
            </div>
          </div>
          {r.mode === 'four' && (
            <label className="rule-gap">
              中午最小间隔（分钟，含）
              <input
                type="number"
                min="1"
                max="720"
                value={r.gapMinutes}
                onChange={/* 把本字段的编辑合并到当前考勤规则，保留其他设置。 */ (e) => patch({ gapMinutes: Number(e.target.value) })}
              />
            </label>
          )}
          <p className="rule-help">
            12:00、12:03、12:10都有卡，间隔10分钟时取12:00与12:10。仅在中午窗口内取卡，无法组成有效节点则待核对，全部原始记录保留。
          </p>
        </div>
      </details>
      <details className="card rule-advanced">
        <summary>
          迟到与早退 <span>宽限 {r.graceMinutes} 分钟 · 可展开调整⌄</span>
        </summary>
        <div className="rule-advanced-body">
          <div className="rule-window-grid">
            <label>
              宽限分钟
              <input
                type="number"
                min="0"
                max="1439"
                value={r.graceMinutes}
                onChange={/* 把本字段的编辑合并到当前考勤规则，保留其他设置。 */ (e) =>
                  patch({ graceMinutes: Number(e.target.value) })
                }
              />
            </label>
            {(['lateMode', 'earlyMode'] as const).map(/* 分别为迟到和早退显示当前采用的计算规则。 */ (key) => (
              <label key={key}>
                {key === 'lateMode' ? '迟到' : '早退'}分钟计算
                <select
                  value={r[key]}
                  onChange={/* 把本字段的编辑合并到当前考勤规则，保留其他设置。 */ (e) => patch({ [key]: e.target.value })}
                >
                  <option value="scheduled">从规定时间计算</option>
                  <option value="excess">仅计算超出宽限部分</option>
                </select>
              </label>
            ))}
          </div>
          <p className="rule-help">
            宽限只影响迟到早退，不补足记录工时。同日班次，暂不支持跨夜。
          </p>
        </div>
      </details>
    </>
  )
}
