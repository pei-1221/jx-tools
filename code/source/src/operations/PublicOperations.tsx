import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { clearLegacyUsageSettings } from './client'
import './operations.css'

/** 显示导出结果提示，遇到困难时进入邮件反馈页。 */
export function PublicOperations() {
  const [notice, setNotice] = useState(false)
  useEffect(/* 清除旧统计设置并监听导出结果。 */ () => {
    clearLegacyUsageSettings()
    /** 在导出后提供反馈入口。 */
    const exported = () => setNotice(true)
    window.addEventListener('jx-exported', exported)
    return /* 页面卸载时移除事件监听。 */ () => {
      window.removeEventListener('jx-exported', exported)
    }
  }, [])
  /** 关闭本次导出提示。 */
  function dismiss() { setNotice(false) }
  return notice && <div className="jx-export-feedback" role="status">
    <span>文件已生成，已发起下载。</span>
    <button className="secondary" onClick={dismiss}>顺利完成</button>
    <Link className="text-link" to="/support" target="_blank" rel="noopener" onClick={dismiss}>遇到困难</Link>
    <button className="secondary" aria-label="关闭导出提示" onClick={dismiss}>×</button>
  </div>
}
