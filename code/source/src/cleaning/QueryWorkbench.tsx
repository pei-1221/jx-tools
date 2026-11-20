import { useEffect, useRef, useState } from 'react'
import type { DataVersion } from '../domain/project'
import type { Cell, TableFormat } from '../domain/spreadsheet'
import { DataPreview } from '../DataPreview'
import { TableExport } from '../TableExport'
import { gridOf, queryHistory, replayQuery, queryLabels } from './table-query'
import type { Action, Grid, Query } from './table-query'
import './query-workbench.css'

const single: Action[] = ['filter','sort','trim','replace','type','distinct']
const multi: Action[] = ['combine','unique','formula','group','tables']
const modes: Partial<Record<Action, [string,string][]>> = {
  filter:[['equals','等于'],['contains','包含'],['empty','为空']],
  sort:[['asc','升序'],['desc','降序']], type:[['number','数字'],['text','文本'],['date','日期']],
  group:[['sum','求和'],['count','计数']], tables:[['append','上下追加'],['match','按键匹配']],
}

type Props = {
  input: DataVersion; result?: DataVersion; sheets: DataVersion[]; busy: boolean
  onSave: (plan: Query[], output: Grid) => Promise<void>
  onExport: (rows: Cell[][], format: TableFormat) => void
  onGuide: () => void
}

/** 表头与工具栏共用同一草稿。确认前显示完整输出，确认后随项目保存。 */
export function QueryWorkbench({ input, result, sheets, busy, onSave, onExport, onGuide }: Props) {
  const plan = queryHistory(result) ?? []
  const [editor,setEditor] = useState<{index:number; q: Query; headers:string[]} | null>(null)
  const [preview,setPreview] = useState<Grid>()
  const [history,setHistory] = useState(false), [error,setError] = useState('')
  const [menu,setMenu] = useState<{column:string; left:number; top:number}>()
  const [saving,setSaving] = useState(false)
  const saveLock = useRef(false)
  const locked = busy || saving
  const current = gridOf(result ?? input), visible = preview ?? current
  const otherSheets = sheets.filter(s => s.id !== input.id)
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(undefined)
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    window.addEventListener('resize',close)
    window.addEventListener('scroll',close,true)
    window.addEventListener('keydown',escape)
    return () => {
      window.removeEventListener('resize',close)
      window.removeEventListener('scroll',close,true)
      window.removeEventListener('keydown',escape)
    }
  },[menu])

  /** 编辑旧步骤时只展示该步骤输入所拥有的字段。 */
  function open(action: Action, column?: string, index = plan.length) {
    setMenu(undefined)
    setError('')
    try {
      const headers = index === plan.length ? current.headers : replayQuery(input,plan.slice(0,index),sheets).headers
      const q = plan[index] ?? { action, columns: column ? [column] : [], mode:modes[action]?.[0][0] ?? '',
        value:'', extra:'', target:action === 'group' ? '汇总结果' : action === 'formula' ? '计算结果' : '合并结果',
        sheet:otherSheets[0]?.id ?? '' }
      setEditor({index,q,headers})
      setPreview(undefined)
    } catch (e) { setError(String(e instanceof Error ? e.message : e)) }
  }
  function patch(change: Partial<Query>) {
    if (!editor) return
    setEditor({...editor,q:{...editor.q,...change}})
    setPreview(undefined)
    setError('')
  }
  function pending() {
    const next = [...plan]
    if (editor) next[editor.index] = editor.q
    return next
  }
  function calculate() {
    try { setPreview(replayQuery(input,pending(),sheets)); setError('') }
    catch(e) { setPreview(undefined); setError(e instanceof Error ? e.message : '预览失败。') }
  }
  async function save(next: Query[], output: Grid) {
    if (saveLock.current || locked) return
    saveLock.current = true
    setSaving(true)
    try {
      await onSave(next,output)
      setPreview(undefined); setEditor(null); setError('')
    } catch(e) { setError(e instanceof Error ? e.message : '保存失败，请重试。') }
    finally { saveLock.current = false; setSaving(false) }
  }
  async function remove(index: number) {
    const next = plan.filter((_,i) => i !== index)
    try {
      const output = replayQuery(input,next,sheets)
      if (window.confirm('移除这一步并重新计算后续步骤？')) await save(next,output)
    } catch (e) { setError(e instanceof Error ? e.message : '后续步骤仍在使用该字段。') }
  }
  const q = editor?.q, names = editor?.headers ?? []
  const other = otherSheets.find(s => s.id === q?.sheet)
  const otherNames = other ? gridOf(other).headers : []
  const choices = (fields: string[]) => <><option value="">请选择</option>{fields.map(name => <option key={name}>{name}</option>)}</>
  return <section className="jq-workbench card" aria-label="表格工作台">
    <div className="jq-bar">
      <div className="jq-tools">{multi.map(action => <button type="button" className="secondary" key={action}
        disabled={locked || !!editor} onClick={() => open(action)}>{queryLabels[action]}</button>)}</div>
      <div className="jq-more"><button className="secondary" disabled={locked || !!editor} onClick={onGuide}>推荐清洗</button>
        <button className="secondary" aria-expanded={history} onClick={() => setHistory(!history)}>步骤（{plan.length}）</button>
        <TableExport label="导出" disabled={locked || !!editor} onExport={format => onExport(current.rows,format)} /></div>
    </div>
    {history && <div className="jq-history"><strong>已应用步骤</strong>
      {!plan.length && <span>暂无步骤</span>}
      {plan.map((step,i) => <div key={i}><span>{i+1}. {queryLabels[step.action]} · {step.columns.join('、') || step.target}</span>
        <button className="secondary" disabled={locked || !!editor} onClick={() => open(step.action,undefined,i)}>编辑</button>
        <button className="secondary" disabled={locked || !!editor} onClick={() => void remove(i)}>移除</button></div>)}</div>}
    {editor && q && <fieldset className="jq-editor" disabled={locked}>
      <legend>{queryLabels[q.action]}{single.includes(q.action) && ' · '+q.columns[0]}</legend>
      {modes[q.action] && <label>方式<select value={q.mode} onChange={e=>patch({mode:e.target.value})}>
        {modes[q.action]!.map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label>}
      {['combine','unique','group'].includes(q.action) && <div className="jq-columns" aria-label="选择列">{names.map(name=><label key={name}>
        <input type="checkbox" checked={q.columns.includes(name)} onChange={e=>patch({columns:e.target.checked ?
          [...q.columns,name] : q.columns.filter(n=>n!==name)})}/>{name}</label>)}</div>}
      {q.action==='formula' && <div className="jq-formula">
        <select aria-label="插入字段" value="" onChange={e=>patch({value:q.value+'['+e.target.value.replaceAll(']',']]')+']'})}>
          <option value="">插入字段</option>{names.map(name=><option key={name}>{name}</option>)}</select>
        {['+','-','*','/','(',')'].map(op=><button type="button" className="secondary" key={op} onClick={()=>patch({value:q.value+op})}>{op}</button>)}
        <label>公式<input value={q.value} onChange={e=>patch({value:e.target.value})} placeholder="[数量] * [单价]" /></label></div>}
      {(q.action==='replace' || q.action==='combine' || (q.action==='filter' && q.mode!=='empty')) &&
        <label>{q.action==='combine'?'分隔符':q.action==='replace'?'查找文字':'筛选值'}<input value={q.value} onChange={e=>patch({value:e.target.value})}/></label>}
      {q.action==='replace' && <label>替换为<input value={q.extra} onChange={e=>patch({extra:e.target.value})}/></label>}
      {q.action==='group' && q.mode==='sum' && <label>求和字段<select value={q.value} onChange={e=>patch({value:e.target.value})}>{choices(names)}</select></label>}
      {q.action==='tables' && <><label>另一张表<select value={q.sheet} onChange={e=>patch({sheet:e.target.value,value:'',extra:''})}>
        <option value="">选择工作表</option>{otherSheets.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        {!other && <span>请导入含两张工作表的工作簿。</span>}
        {q.mode==='match' && <><label>本表匹配列<select value={q.columns[0]??''} onChange={e=>patch({columns:[e.target.value]})}>{choices(names)}</select></label>
          <label>对方匹配列<select value={q.value} onChange={e=>patch({value:e.target.value})}>{choices(otherNames)}</select></label>
          <label>带入字段<select value={q.extra} onChange={e=>patch({extra:e.target.value})}>{choices(otherNames)}</select></label></>}</>}
      {(['formula','combine','group'].includes(q.action) || (q.action==='tables' && q.mode==='match')) &&
        <label>结果列名<input value={q.target} onChange={e=>patch({target:e.target.value})}/></label>}
      <div className="jq-editor-actions"><button className="secondary" onClick={()=>{setEditor(null);setPreview(undefined);setError('')}}>取消</button>
        {preview ? <button onClick={()=>void save(pending(),preview)}>应用</button> : <button onClick={calculate}>预览</button>}</div>
    </fieldset>}
    {error && <p role="alert" className="jx-clean-error">{error}</p>}
    {preview && <p role="status">结果预览 · {preview.rows.length-1} 行</p>}
    <DataPreview rows={visible.rows} renderHeader={i=><button className="jq-col" disabled={locked || !!editor} aria-label={visible.headers[i]+' 列操作'}
      aria-expanded={menu?.column===visible.headers[i]} onClick={e=>{
        const box=e.currentTarget.getBoundingClientRect()
        setMenu({column:visible.headers[i],left:Math.max(4,Math.min(box.left,window.innerWidth-184)),top:Math.max(4,Math.min(box.bottom,window.innerHeight-260))})
      }}>{visible.headers[i]} <span aria-hidden="true">⌄</span></button>}/>
    {menu && <><div className="jq-dismiss" onClick={()=>setMenu(undefined)} /><div className="jq-menu" aria-label={menu.column+' 操作'}
      style={{left:menu.left,top:menu.top}}>{single.map(action=><button className="secondary" key={action} onClick={()=>open(action,menu.column)}>{queryLabels[action]}</button>)}</div></>}
  </section>
}
