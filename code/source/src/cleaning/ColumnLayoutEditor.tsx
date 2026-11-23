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
        <button type="button" onClick={() => onChange([...names])}>全选</button>
        <button type="button" onClick={() => onChange([])}>清空</button>
      </div>
      <div className="jq-column-items" role="group" aria-label="要保留的列">
        {names.map(name => <label key={name}><input type="checkbox" checked={kept.has(name)}
          onChange={e => onChange(names.filter(n => n === name ? e.target.checked : kept.has(n)))}/>{name}</label>)}
      </div>
      {!columns.length && <small role="status">请至少保留一列</small>}
    </div>
  }
  const index = columns.indexOf(selected)
  function move(to: number) {
    if (index < 0 || to < 0 || to >= columns.length || to === index) return
    const next = [...columns]
    next.splice(index, 1)
    next.splice(to, 0, selected)
    onChange(next)
  }
  return <div className="jq-column-layout">
    <div className="jq-column-items" role="group" aria-label="当前列顺序">
      {columns.map(name => <button type="button" key={name} className="secondary"
        aria-pressed={selected === name} onClick={() => setSelected(name)}>{name}</button>)}
    </div>
    <div className="jq-column-shortcuts">
      <button type="button" disabled={index <= 0} onClick={() => move(index - 1)}>左移</button>
      <button type="button" disabled={index < 0 || index === columns.length - 1} onClick={() => move(index + 1)}>右移</button>
      <label>移至位置 <select value={index} onChange={e => move(Number(e.target.value))}>
        {columns.map((name, i) => <option key={name} value={i}>第 {i + 1} 列</option>)}
      </select></label>
    </div>
  </div>
}
