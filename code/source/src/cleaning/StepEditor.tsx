import type { CleaningCorrection, CleaningStep } from './types'
import { stepLabel } from './catalog'
/** 编辑单项清洗操作的参数。 */
export function StepEditor({
  step,
  headers,
  onChange,
  onReviewCorrection,
  disabled,
}: {
  step: CleaningStep
  headers: string[]
  onChange: (step: CleaningStep) => void
  onReviewCorrection?: (correction: CleaningCorrection) => void
  disabled: boolean
}) {
  /** 在当前步骤基础上合并本次字段变更，通知工作台重新预览。 */
  const set = (patch: Partial<CleaningStep>) => onChange({ ...step, ...patch })
  return (
    <fieldset className="jx-clean-editor" disabled={disabled}>
      <h3>{stepLabel(step)}</h3>
      {step.operation === 'manualCorrection' ? (
        <p>修正仅应用到下列记录。调整步骤顺序后，请重新核对对应行和原值。</p>
      ) : step.operation === 'removeEmptyRows' ? (
        <p>处理范围：整行全部列</p>
      ) : (
        <label>
          处理列
          <select
            aria-label="处理列"
            value={step.columns.length === 1 ? String(step.columns[0]) : 'multiple'}
            onChange={/* 将所选工作表列保存为此校验步骤的处理目标。 */ (e) => set({ columns: [Number(e.target.value)] })}
          >
            <option value="multiple" disabled>
              {step.columns.length ? '已选择 ' + step.columns.length + ' 列' : '请选择处理列'}
            </option>
            {headers.map(/* 转换 headers 中的每一项，生成下拉选项。 */ (label, index) => (
              <option value={index} key={index}>
                {label}（第{index + 1}列）
              </option>
            ))}
          </select>
        </label>
      )}
      {step.operation !== 'manualCorrection' && <p className="jx-clean-tip">也可直接勾选字段，支持多列。</p>}
      {onReviewCorrection && step.corrections?.map(/* 展示原始行列和人工修正值供再次核实。 */ (correction) => (
        <div className="jx-clean-replay-correction" key={correction.inputRow + ':' + correction.column}>
          <label>
            输入表第 {correction.inputRow + 1} 行 · {headers[correction.column]}
            <input
              value={correction.value}
              onChange={/* 编辑当前纠错项，保留步骤中的其他修正。 */ (event) => set({ corrections: step.corrections?.map(/* 转换 corrections 中的每一项，按entry等于correction选择对应结果。 */ (entry) =>
                entry === correction ? { ...entry, value: event.target.value } : entry
              ) })}
            />
          </label>
          <button type="button" className="secondary" onClick={/* 点击时，通知调用方执行 onReviewCorrection。 */ () => onReviewCorrection(correction)}>核对原值</button>
          <button type="button" className="secondary" onClick={/* 仅移除所选的人工修正规则。 */ () =>
            set({ corrections: step.corrections?.filter(/* 保留满足“entry不等于correction”的记录。 */ (entry) => entry !== correction) })
          }>移除此修正</button>
        </div>
      ))}
      {step.operation === 'amount' && (
        <label>
          单位
          <select value={step.value} onChange={/* 保存本步骤选择的目标值或处理选项。 */ (e) => set({ value: e.target.value })}>
            <option value="auto">自动识别人民币格式</option>
            {['元', '¥', '￥'].map(/* 转换 ['元', '¥', '￥'] 中的每一项，生成下拉选项。 */ (value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      )}
      {step.operation === 'round' && (
        <label>
          保留小数位
          <select value={step.digits} onChange={/* 保存小数精度，后续数值转换按此位数处理。 */ (e) => set({ digits: Number(e.target.value) })}>
            {[0, 1, 2, 3, 4, 5, 6].map(/* 转换 [0, 1, 2, 3, 4, 5, 6] 中的每一项，生成下拉选项。 */ (value) => (
              <option key={value} value={value}>
                {value}位
              </option>
            ))}
          </select>
        </label>
      )}
      {step.operation === 'date' && (
        <label>
          目标格式
          <select value={step.format} onChange={/* 保存日期输出格式，仅影响本步骤生成的结果。 */ (e) => set({ format: e.target.value })}>
            {['YYYY-MM-DD', 'YYYY/MM/DD', 'YYYY年MM月DD日'].map(/* 列出支持的年月日显示格式。 */ (value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      )}
      {step.operation === 'date' && (
        <>
          <label>
            短日期顺序
            <select
              aria-label="短日期顺序"
              value={step.dateOrder ?? 'reject'}
              onChange={/* 指定含歧义日期文本的年月日排列顺序。 */ (e) => set({ dateOrder: e.target.value as CleaningStep['dateOrder'] })}
            >
              <option value="reject">不猜测，保留并提示</option>
              <option value="mdy">月 / 日 / 年</option>
              <option value="dmy">日 / 月 / 年</option>
            </select>
          </label>
          <label>
            日期含时间
            <select
              aria-label="日期含时间"
              value={step.dateTime ?? 'reject'}
              onChange={/* 指定带时间的日期输入如何处理。 */ (e) => set({ dateTime: e.target.value as CleaningStep['dateTime'] })}
            >
              <option value="preserve">保留时间（默认）</option>
              <option value="reject">保留原值并提示</option>
            </select>
          </label>
          <details>
            <summary>更多日期设置</summary>
            <label>
              数字日期来源
              <select
                aria-label="数字日期来源"
                value={step.dateInput ?? 'auto'}
                onChange={/* 限定本步骤接受的日期输入类型。 */ (e) => set({ dateInput: e.target.value as CleaningStep['dateInput'] })}
              >
                <option value="auto">自动：8位年月日 / Excel数值</option>
                <option value="excel">Excel序号（含数字文本）</option>
              </select>
            </label>
            <label>
              两位年份所属世纪
              <select
                aria-label="两位年份所属世纪"
                value={step.twoDigitYearBase ?? ''}
                onChange={/* 为两位年份指定世纪，留空时交由日期规则判断。 */ (e) =>
                  set({
                    twoDigitYearBase: e.target.value
                      ? (Number(e.target.value) as 1900 | 2000)
                      : undefined,
                  })
                }
              >
                <option value="">不猜测，保留并提示</option>
                <option value="2000">2000—2099年</option>
                <option value="1900">1900—1999年</option>
              </select>
            </label>
          </details>
        </>
      )}
      {step.operation === 'phone' && (
        <>
          <label>
            号码规则
            <select
              aria-label="号码规则"
              value={step.phoneRegion ?? 'cn'}
              onChange={/* 保存手机号码校验适用的地区。 */ (e) => set({ phoneRegion: e.target.value as CleaningStep['phoneRegion'] })}
            >
              <option value="cn">中国大陆手机号</option>
              <option value="generic">仅整理分隔符（不验证地区）</option>
            </select>
          </label>
          {step.phoneRegion !== 'generic' && (
            <label>
              输出格式
              <select
                aria-label="手机号输出格式"
                value={step.phoneOutput ?? 'local'}
                onChange={/* 选择输出十一位号码或带国家区号的国际格式。 */ (e) =>
                  set({ phoneOutput: e.target.value as CleaningStep['phoneOutput'] })
                }
              >
                <option value="local">11位号码</option>
                <option value="international">+86 国际格式</option>
              </select>
            </label>
          )}
        </>
      )}
      {step.operation === 'certificate' && (
        <label>
          证件规则
          <select
            aria-label="证件规则"
            value={step.certificateMode ?? 'cn'}
            onChange={/* 选择中国居民身份证校验或通用证件文本整理。 */ (e) =>
              set({ certificateMode: e.target.value as CleaningStep['certificateMode'] })
            }
          >
            <option value="cn">18位居民身份证（含校验位）</option>
            <option value="generic">通用英数证件（仅整理格式）</option>
          </select>
        </label>
      )}
      {step.operation === 'time' && (
        <label>
          目标格式
          <select value={step.format} onChange={/* 保存本项文本或号码的目标格式。 */ (e) => set({ format: e.target.value })}>
            {['HH:mm:ss', 'HH:mm'].map(/* 转换 ['HH:mm:ss', 'HH:mm'] 中的每一项，生成下拉选项。 */ (value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </label>
      )}
      {step.operation === 'deduplicate' && (
        <label>
          重复时保留
          <select
            value={step.keep}
            onChange={/* 选择重复行保留首次还是末次出现的记录。 */ (e) => set({ keep: e.target.value as 'first' | 'last' })}
          >
            <option value="first">第一条</option>
            <option value="last">最后一条</option>
          </select>
        </label>
      )}
      {step.operation === 'replace' && (
        <>
          <label>
            查找内容
            <input value={step.value} onChange={/* 保存待查找或填入的文本值。 */ (e) => set({ value: e.target.value })} />
          </label>
          <label>
            替换为
            <input
              value={step.replacement}
              onChange={/* 保存匹配成功时写入的替代内容。 */ (e) => set({ replacement: e.target.value })}
              placeholder="留空表示删除匹配文字"
            />
          </label>
        </>
      )}
      <div className="jx-clean-policy">
        转换失败：保留该步输入值并标记。
        <br />
        {step.operation === 'phone'
          ? '输出为文本；不验证号码是否开通，分机和多个号码需人工核对。'
          : step.operation === 'certificate'
            ? '不联网验证身份或行政区划；长数字不猜测还原，不自动修改校验位。'
            : step.operation === 'email'
              ? '保留用户名大小写，只将域名转小写；不验证邮箱能否收信。'
              : step.operation === 'date'
                ? '无效日期不修正；保留时间，不自动换时区。Excel日期系统沿用原工作簿。'
                : '前导零编码与超过15位数字不自动转数值。'}
      </div>
    </fieldset>
  )
}
