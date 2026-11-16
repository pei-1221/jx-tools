import { useState } from 'react'
import { setUsageConsent, usageConsent } from './client'
export function UsageSetting() {
  const [enabled,setEnabled]=useState(usageConsent)
  return <label><input type="checkbox" checked={enabled} onChange={e=>{setEnabled(e.target.checked);setUsageConsent(e.target.checked)}}/>允许发送匿名使用统计（模块、步骤、耗时与结果，不含表格内容）。可随时关闭。</label>
}
