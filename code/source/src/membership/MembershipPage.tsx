import { Link } from 'react-router-dom'
import { ToolIcon } from '../ToolIcon'
import './limited-free.css'

const modules = [
  { path: 'cleaning', title: '数据清洗', features: ['清洗步骤方案复用'] },
  { path: 'attendance', title: '考勤核对', features: ['跨月复用排班规则', '多套考勤规则匹配'] },
] as const

export function MembershipPage() {
  return <section className="site-page jx-free-page" aria-labelledby="membership-title">
    <h1 id="membership-title">限免</h1>
    <div className="jx-free-modules">{modules.map(module =>
      <article key={module.path}>
        <h2><ToolIcon name={module.path} />{module.title}</h2>
        <ul>{module.features.map(feature => <li key={feature}>{feature}</li>)}</ul>
        <Link className="jx-free-enter" to={'/' + module.path}>进入工具</Link>
      </article>
    )}</div>
  </section>
}
