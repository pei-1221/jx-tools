import { useMemo, useState } from 'react'
import type { DateDisplayLookup } from '../domain/spreadsheet'
import type { Grid } from './table-query'

/** 逐条核对本次要移除的记录，只渲染当前一条，大批删除时也可浏览。 */
export function TailRowsPreview({before, first, originRow, display}: {
  before: Grid; first: number; originRow?: number; display?: DateDisplayLookup
}) {
  const [offset, setOffset] = useState(0)
  const count = before.rows.length - first
  const index = first + Math.min(offset, count - 1)
  const source = before.sourceRows[index - 1]
  const dates = useMemo(() => {
    const formats = new Map<number, string>()
    for (const [r,c,,text] of before.dateCells ?? []) if (r === index) formats.set(c, text)
    return formats
  }, [before.dateCells, index])
  const fields = before.rows[index].flatMap((value, c) => {
    if (value === null || value === '') return []
    const text = dates.get(c) ?? display?.(source, before.sourceColumns?.[c] ?? c, value) ?? String(value)
    return [{name: before.headers[c], text}]
  })
  return <div className="jq-attention jq-tail-preview" aria-label="待删除记录">
    <strong>待删除</strong>
    <span>{source > 0 && originRow !== undefined ? '原表第 '+(source+originRow)+' 行' : '当前结果第 '+index+' 条'}</span>
    <span className="jq-tail-values">{fields.map(({name,text}) => fields.length===1 ? text : name+'：'+text).join('　·　') || '空白行'}</span>
    {count > 1 && <div className="jq-tail-nav">
      <button type="button" disabled={index===first} onClick={()=>setOffset(index-first-1)}>上一条</button>
      <span>{index-first+1} / {count}</span>
      <button type="button" disabled={index===before.rows.length-1} onClick={()=>setOffset(index-first+1)}>下一条</button>
    </div>}
  </div>
}
