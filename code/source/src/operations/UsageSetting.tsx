import { useState } from 'react'
import { setUsageConsent, usageConsent } from './client'
/** 显示并更新本机的使用统计授权设置。 */
export function UsageSetting() {
  const [enabled,setEnabled]=useState(usageConsent)
  return <div><label><input type="checkbox" checked={enabled} onChange={/* 输入或选择改变时，更新enabled，更新usageConsent。 */ e=>{setEnabled(e.target.checked);setUsageConsent(e.target.checked)}}/>允许发送匿名考勤使用统计</label>
    <p>默认关闭。开启后，服务可用时会发送随机标识、操作步骤、耗时、结果、程序版本及错误码，表格内容留在本机。关闭后停止上报并移除本机设备标识，已发送的统计记录仍会保留。</p></div>
}
