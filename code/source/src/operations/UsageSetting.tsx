import { useState } from 'react'
import { setUsageConsent, usageConsent } from './client'
/** 显示并更新本机的使用统计授权设置。 */
export function UsageSetting() {
  const [enabled,setEnabled]=useState(usageConsent)
  return <label><input type="checkbox" checked={enabled} onChange={/* 输入或选择改变时，更新enabled，更新usageConsent。 */ e=>{setEnabled(e.target.checked);setUsageConsent(e.target.checked)}}/>允许发送匿名使用统计（模块、步骤、耗时与结果，不含表格内容）。可随时关闭。</label>
}
