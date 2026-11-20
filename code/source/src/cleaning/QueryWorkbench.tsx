import { useEffect, useRef, useState } from 'react'
import type { DataVersion } from '../domain/project'
import type { Cell, TableFormat } from '../domain/spreadsheet'
import { DataPreview } from '../DataPreview'
import { TableExport } from '../TableExport'
import { applyQuery, gridOf, queryHistory, replayQuery, queryLabels } from './table-query'
import type { Action, Grid, Query } from './table-query'
import './query-workbench.css'

const primary: Action[] = ['filter','sort','replace','distinct']
const single: Action[] = [...primary,'trim','type','amount','number','round','date']
const subgroups: Record<string, Action[]> = {'数字整理':['amount','number','round'], '格式与文本':['trim','type','date']}
const multi: Action[] = ['combine','unique','formula','group','tables']
const modes: Partial<Record<Action, [string,string][]>> = {
  round:['2','0','1','3','4','5','6'].map(n=>[n,n+' 位小数']), date:['YYYY-MM-DD','YYYY/MM/DD','YYYY年MM月DD日'].map(f=>[f,f]),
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
  const [submenu,setSubmenu] = useState('')
  const [required,setRequired] = useState<{column:string; rows:number[]}>()
  const [removed,setRemoved] = useState<number>()
  const trigger = useRef<HTMLButtonElement | null>(null)
  const [saving,setSaving] = useState(false)
  const saveLock = useRef(false)
  const locked = busy || saving
  const current = gridOf(result ?? input), visible = preview ?? current
  const otherSheets = sheets.filter(s => s.id !== input.id)
  useEffect(() => {
    if (!menu) return
    const close = () => setMenu(undefined)
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') {close(); trigger.current?.focus()} }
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
    setRequired(undefined)
    setRemoved(undefined)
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
    try {
      const steps = pending()
      if (editor && ['unique','distinct'].includes(editor.q.action)) {
        const before = replayQuery(input,steps.slice(0,editor.index),sheets)
        const after = applyQuery(before,editor.q,sheets,input.date1904)
        setRemoved(before.rows.length - after.rows.length)
      }
      setPreview(replayQuery(input,steps,sheets)); setError('')
    }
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
      <div className="jq-more">
        <button className="secondary" aria-expanded={history} onClick={() => setHistory(!history)}>步骤（{plan.length}）</button>
        <TableExport label="导出" disabled={locked || !!editor} onExport={format => onExport(current.rows,format)} /></div>
    </div>
    {history && <div className="jq-history"><strong>已应用步骤</strong> <button className="secondary" disabled={locked || !!editor} onClick={onGuide}>异常核对与人工修正</button>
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
    {preview && <p role="status">结果预览 · {preview.rows.length-1} 行{removed !== undefined && ['unique','distinct'].includes(q?.action ?? '') && ' · 本步移除 '+removed+' 行'}</p>}
    {required && <div className="jq-check" role="status">「{required.column}」缺失 {required.rows.length} 处
      {required.rows.length > 0 && ' · 表格第 '+required.rows.slice(0,12).join('、')+' 行'+(required.rows.length > 12?' 等':'')}
      <button type="button" className="secondary" onClick={()=>setRequired(undefined)}>关闭</button></div>}
    <DataPreview rows={visible.rows} renderHeader={(i,cell)=>{
      const label = visible.headers[i]
      const raw = String(cell ?? '').trim()
      const warning = !raw ? '表头为空' : visible.rows[0].some((v,j)=>j!==i && String(v??'').trim()===raw) ? '表头重名' : ''
      return <button type="button" className="jq-col" disabled={locked || !!editor} aria-label={label+' 列操作'}
        title={warning || undefined} aria-expanded={menu?.column===label} onClick={e=>{
          trigger.current=e.currentTarget
          const box=e.currentTarget.getBoundingClientRect()
          setSubmenu('')
          setMenu({column:label,left:Math.max(4,Math.min(box.right-176,window.innerWidth-180)),
            top:Math.max(4,Math.min(box.bottom,window.innerHeight-286))})
        }}><span className="jq-col-name">{label}{warning && <small title={warning}> ⚠</small>}</span>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>}}/>
    {menu && <><div className="jq-dismiss" onClick={()=>setMenu(undefined)} />
      <div className="jq-menu" aria-label={menu.column+' 操作'} style={{left:menu.left,top:menu.top}}>
        {primary.map(action=><button type="button" className="secondary" key={action} onPointerEnter={()=>setSubmenu('')} onClick={()=>open(action,menu.column)}>{queryLabels[action]}</button>)}
        {Object.entries(subgroups).map(([label,actions])=><div key={label} className="jq-subgroup">
          <button type="button" className="secondary" aria-expanded={submenu===label} onPointerEnter={e=>{if(e.pointerType==='mouse')setSubmenu(label)}} onClick={()=>setSubmenu(label)}>{label} ‹</button>
          {submenu===label && <div className={'jq-submenu '+(menu.left>=160?'jq-fly-left':'jq-fly-right')}>
            {actions.map(action=><button type="button" key={action} className="secondary" onClick={()=>open(action,menu.column)}>{queryLabels[action]}</button>)}
          </div>}
        </div>)}
        <button type="button" className="secondary" onPointerEnter={()=>setSubmenu('')} onClick={()=>{
          const column=visible.headers.indexOf(menu.column)
          const missing:number[]=[]
          visible.rows.slice(1).forEach((row,index)=>{if(!String(row[column]??'').trim()) missing.push(index+2)})
          setRequired({column:menu.column,rows:missing})
          setMenu(undefined)
          trigger.current?.focus()
        }}>检查必填</button>
      </div></>}
  </section>
}
