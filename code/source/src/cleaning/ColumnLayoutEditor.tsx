import {useState} from 'react'

type Props = {
  action: 'keepColumns' | 'orderColumns'
  names: string[]
  columns: string[]
  onChange: (columns: string[]) => void
}

/** 勾选列沿用原顺序。调序时可逐列移动，也可直接指定目标位置。 */
export function ColumnLayoutEditor({action, names, columns, onChange}: Props) {
  const [selected, setSelected] = useState(columns[0])
  if (action === 'keepColumns') {
    const kept = new Set(columns)
    return <div className="jq-column-layout">
      <div className="jq-column-shortcuts">
        <button type="button" onClick={/* 保留当前全部列。 */ () => onChange([...names])}>全选</button>
        <button type="button" onClick={/* 清空保留列的选择。 */ () => onChange([])}>清空</button>
      </div>
      <div className="jq-column-items" role="group" aria-label="要保留的列">
        {names.map(/* 为每列展示保留选项。 */ name => <label key={name}><input type="checkbox" checked={kept.has(name)}
          onChange={/* 按原始列序更新勾选结果。 */ e => onChange(names.filter(/* 仅改变本次切换的列。 */ n => n === name ? e.target.checked : kept.has(n)))}/>{name}</label>)}
      </div>
      {!columns.length && <small role="status">请至少保留一列</small>}
    </div>
  }
  const index = columns.indexOf(selected)
  /** 将选中列移动到有效的目标位置。 */
  function move(to: number) {
    if (index < 0 || to < 0 || to >= columns.length || to === index) return
    const next = [...columns]
    next.splice(index, 1)
    next.splice(to, 0, selected)
    onChange(next)
  }
  return <div className="jq-column-layout">
    <div className="jq-column-items" role="group" aria-label="当前列顺序">
      {columns.map(/* 展示可调整顺序的列。 */ name => <button type="button" key={name} className="secondary"
        aria-pressed={selected === name} onClick={/* 选中待移动列。 */ () => setSelected(name)}>{name}</button>)}
    </div>
    <div className="jq-column-shortcuts">
      <button type="button" disabled={index <= 0} onClick={/* 将列左移一位。 */ () => move(index - 1)}>左移</button>
      <button type="button" disabled={index < 0 || index === columns.length - 1} onClick={/* 将列右移一位。 */ () => move(index + 1)}>右移</button>
      <label>移至位置 <select value={index} onChange={/* 将列移动到用户指定的位置。 */ e => move(Number(e.target.value))}>
        {columns.map(/* 列出所有可移动到的位置。 */ (name, i) => <option key={name} value={i}>第 {i + 1} 列</option>)}
      </select></label>
    </div>
  </div>
}
