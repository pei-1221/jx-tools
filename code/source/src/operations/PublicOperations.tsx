import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { initializeOperations, recordStage } from './client'
import './operations.css'

/** 保留统计授权与导出结果提示，遇到困难时进入邮件反馈页。 */
export function PublicOperations() {
  const [notice, setNotice] = useState(false)
  useEffect(/* 初始化统计并监听考勤访问及导出。 */ () => {
    void initializeOperations()
    /** 在导出后提供反馈入口。 */
    const exported = () => setNotice(true)
    /** 进入考勤页时记录已授权的访问。 */
    const visit = () => { if (location.hash === '#/attendance') recordStage('visit') }
    window.addEventListener('hashchange', visit)
    window.addEventListener('jx-exported', exported)
    return /* 页面卸载时移除事件监听。 */ () => {
      window.removeEventListener('hashchange', visit)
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
