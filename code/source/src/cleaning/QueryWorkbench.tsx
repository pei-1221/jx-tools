import { Fragment, useMemo, useEffect, useRef, useState } from 'react'
import {dataTask} from '../workers/client'
import {limits} from '../domain/resource-limits'
import type { DataVersion, Project } from '../domain/project'
import type { Cell, TableFormat, ExportDates } from '../domain/spreadsheet'
import { DataPreview } from '../DataPreview'
import { TableExport } from '../TableExport'
import { applyQuery, gridOf, queryHistory, replayQuery, queryLabels } from './table-query'
import type { Action, Grid, Query } from './table-query'
import { address, rowKey } from './query-review'
import type { Issue, Review } from './query-review'
import { WorkbenchPopover } from './WorkbenchPopover'
import { TailRowsPreview } from './TailRowsPreview'
import { StepEditor } from './StepEditor'
import { previewFeedback, changeDescription } from './query-feedback'
import { matchPairs, matchOutputs, nextMatchTitle } from './match-worksheet'
import { ColumnLayoutEditor } from './ColumnLayoutEditor'
import { FilterValuePicker } from './FilterValuePicker'
import { sumReview } from './restore-sums'
import { columnTotal, formatTotal, groupedSumColumn } from './table-totals'
import { calendarColumns } from './calendar-group'
import { withSheetHeader } from './sheet-header'
import { ColumnMenu } from './ColumnMenu'
import { IssueEditor } from './IssueEditor'
import { useDateDisplay } from './useDateDisplay'
import './query-workbench.css'

const toolGroups = [
  {label:'行处理', actions:['removeEmptyRows','removeTailRows','markDuplicates']},
  {label:'列处理', actions:['keepColumns','orderColumns']},
] as const
const multi: Action[] = ['combine','unique','formula','group','tables']
// 只有选定列后不需要再填参数的操作，才在打开时计算草稿。
const immediatePreview = new Set<Action>([
  'trim','collapseSpaces','removeSpaces','invisible','upper','lower','halfWidth','fullWidth',
  'amount','number','percent','type','required',
  'distinct','removeEmptyRows','fillDown','fillUp',
])
const modes: Partial<Record<Action, [string,string][]>> = {
  split:[['slash','斜杠 /'],['comma','逗号 ,'],['chineseComma','中文逗号 ，'],['semicolon','分号 ;'],['space','空格'],['tab','制表符'],['custom','自定义']],
  time:[['HH:mm:ss','时:分:秒'],['HH:mm','时:分']],
  formatPhone:[['local','大陆手机号'],['international','带 +86'],['generic','仅整理分隔符'],['phone','仅检查大陆手机号']],
  formatCertificate:[['cn','居民身份证'],['generic','通用证件'],['certificate','仅检查居民身份证']],
  formatEmail:[['','统一邮箱格式'],['email','仅检查邮箱格式']],
  round:['2','0','1','3','4','5','6'].map(n=>[n,n+' 位小数']), date:['YYYY-MM-DD','YYYY/MM/DD','YYYY年MM月DD日'].map(f=>[f,f]),
  filter:[['equals','等于'],['contains','包含'],['notContains','不包含'],['empty','为空'],['notEmpty','不为空']],
  dateOffset:[['add','加'],['subtract','减']],
  sort:[['asc','升序'],['desc','降序']],
  group:[['sum','求和'],['count','计数']], tables:[['append','上下追加'],['match','按键匹配']],
}

// 表头仅提供整理入口；检查方式复用旧步骤标识，已保存的项目可原样重放。
const contactTools = {phone:'formatPhone',certificate:'formatCertificate',email:'formatEmail'} as const
function isContactCheck(value:string):value is keyof typeof contactTools {
  return Object.hasOwn(contactTools,value)
}

/** 旧项目的类型步骤沿用原模式，菜单只创建转为文本的新步骤。 */
function stepTitle(q:Query){
  if(q.action==='type')return q.mode==='number'?'文本转数字':q.mode==='date'?'统一日期格式':'转为文本'
  return queryLabels[q.action]
}

type Props = {
  sourceSheetId?:string; onEditing?:(value:boolean)=>void
  mergeOwnerId?:string; fileName:string; sourceBytes?:Uint8Array; input: DataVersion; result?: DataVersion; sheets: DataVersion[]; busy: boolean
  onSave: (plan: Query[], output: Grid, file?:Project) => Promise<void>
  onExport: (rows: Cell[][], format: TableFormat, dates?:ExportDates) => void
  restored?: Query[]; recovery?: import('react').ReactNode
}

/** 表头与工具栏共用同一草稿。确认前显示完整输出，确认后随项目保存。 */
export function QueryWorkbench({ input, result, sheets:storedSheets, mergeOwnerId, sourceSheetId, onEditing, fileName, sourceBytes, busy, onSave, onExport, recovery, restored }: Props) {
  const [stagedFile,setStagedFile]=useState<Project>()
  const [reading,setReading]=useState(false)
  const fileInput=useRef<HTMLInputElement>(null)
  const fileRequest=useRef<AbortController|undefined>(undefined)
  useEffect(()=>()=>fileRequest.current?.abort(),[])
  const sheets=useMemo(()=>stagedFile?[...storedSheets,...stagedFile.versions]:storedSheets,[storedSheets,stagedFile])
  const [dismissedDraft,setDismissedDraft]=useState(false)
  const plan = useMemo(() => queryHistory(result) ?? (dismissedDraft ? undefined : restored) ?? [], [result, restored, dismissedDraft])
  const [editor,setEditor] = useState<{index:number; q: Query; headers:string[]; before?:Grid} | null>(()=>!result && restored?.length ?
    {index:0,q:restored[0],headers:gridOf(input).headers}:null)
  const editing=!!editor
  useEffect(()=>{onEditing?.(editing);return ()=>onEditing?.(false)},[editing,onEditing])
  const [preview,setPreview] = useState<Grid>()
  const [error,setError] = useState('')
  const [menu,setMenu] = useState<{column:string; right:number; bottom:number}>()
  const [manual,setManual] = useState<Issue>()
  const [review,setReview]=useState<Review & {before:Grid}>()
  const [active,setActive]=useState<number>()
  const [group,setGroup]=useState(0)
  const [page,setPage]=useState(0)
  const {display,loading:loadingFormats}=useDateDisplay(sourceBytes,fileName,input.sheetName)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const [saving,setSaving] = useState(false)
  const saveLock = useRef(false)
  const parentReview = sumReview(input)
  const recoveryIssue = parentReview ?? sumReview(result)
  const locked = busy || saving || reading
  const current = useMemo(()=>gridOf(result??input),[result,input])
  const checking=preview?review:undefined
  const duplicate=checking?.duplicates[group]
  const manualInput=useMemo(()=>{
    if(editor?.q.action!=='manual')return undefined
    return replayQuery(input,plan.slice(0,editor.index),sheets)
  },[input,sheets,editor,plan])
  const inspectingDate=editor?.q.calendarGroup && active!==undefined && checking?.issues[active]
  const visible=(duplicate || inspectingDate) && checking?checking.before:preview??manualInput??current
  const totalKey = 'jx-cleaning-totals:' + input.id
  const [totalChoices,setTotalChoices] = useState<Map<string,boolean>>(() => {
    try { return new Map(JSON.parse(sessionStorage.getItem(totalKey) ?? '[]')) }
    catch { return new Map() }
  })
  const defaultTotal = useMemo(() => {
    if (!editor || (!preview && !manualInput)) return groupedSumColumn(result ? plan : [])
    const steps = plan.slice(0,editor.index)
    if (preview && !duplicate && !inspectingDate) steps.push(editor.q)
    return groupedSumColumn(steps)
  },[editor,preview,manualInput,result,plan,duplicate,inspectingDate])
  const totals = useMemo(() => {
    const values = new Map<number,string>()
    visible.headers.forEach((name,index) => {
      if (totalChoices.get(name) ?? (name === defaultTotal)) values.set(index,columnTotal(visible,index))
    })
    return values
  },[visible,totalChoices,defaultTotal])
  function toggleTotal(name:string) {
    const next = new Map(totalChoices)
    next.set(name,!totals.has(visible.headers.indexOf(name)))
    setTotalChoices(next)
    try { sessionStorage.setItem(totalKey,JSON.stringify([...next])) } catch { /* 当前页面仍可核对 */ }
    setMenu(undefined)
  }
  const appendedText=useMemo(()=>new Map(visible.dateCells?.map(([r,c,,text])=>[r*limits.columns+c,text])),[visible.dateCells])
  const issues=useMemo(()=>new Map((!editor?.q.calendarGroup || inspectingDate) ? checking?.issues.map(i=>[i.row,i]) : []),[checking,editor?.q.calendarGroup,inspectingDate])
  const issue=active!==undefined?checking?.issues[active]:undefined
  const peers=useMemo(()=>new Set(duplicate?.rows),[duplicate])
  const origin=display?.origin??(/\.csv$/i.test(fileName)?{r:0,c:0}:undefined)
  const reviewCoordinate=(row:number,column:number)=>address(checking?.before??visible,row,column,origin,input.rows[0]?.length)
  const coordinate=(row:number,column:number)=>address(visible,row,column,origin,input.rows[0]?.length)
  function locate(index:number){
    if(!checking?.issues.length)return
    const i=(index+checking.issues.length)%checking.issues.length
    setActive(i);setPage(Math.floor((checking.issues[i].row-1)/20))
  }
  const otherSheets = sheets.filter(s => s.id !== (sourceSheetId??input.id))
  useEffect(() => {
    if (!menu) return
    const close = (event:Event) => { if (!(event.target instanceof Element && event.target.closest('[data-panel]'))) setMenu(undefined) }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') {setMenu(undefined); trigger.current?.focus()} }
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
    setManual(undefined)
    setReview(undefined)
    setActive(undefined);setGroup(0)
    setError('')
    try {
      const before = index === plan.length && (result || !plan.length) ? current : replayQuery(input,plan.slice(0,index),sheets)
      const headers = before.headers
      const q = plan[index] ?? { action, columns: action === 'keepColumns' || action === 'orderColumns' ? [...headers] : column ? [column] : [], mode:action==='type'?'text':modes[action]?.[0][0] ?? '',
        ...(action==='filter' && {filterValues:[],filterDisplay:true}),
        value:action==='dateOffset'?'10':action==='removeTailRows'?'1':'', extra:'', target:action==='dateOffset' ? (column==='发货时间'?'预计确认时间':column+'计算结果') : action === 'markDuplicates' ? '重复标记' : action === 'group' ? '汇总结果' : action === 'formula' ? '计算结果' : '合并结果',
        ...(action==='tables' && {sheetHeaderIndex:otherSheets[0]?.cleaningHeaderIndex}), sheet:otherSheets[0]?.id ?? '' }
      const draft = {index,q:{...q,review:true,...(action==='rename' && !plan[index]?{target:String(before.rows[0][headers.indexOf(column??'')]??'')}:{})},headers,before}
      setEditor(draft)
      setPreview(undefined)
      if(immediatePreview.has(action)) calculate(draft.q,draft,before)
    } catch (e) { setError(String(e instanceof Error ? e.message : e)) }
  }
  function patch(change: Partial<Query>) {
    if (!editor) return
    setManual(undefined);setActive(undefined);setGroup(0)
    setEditor({...editor,q:{...editor.q,decisions:undefined,keepRows:undefined,...change}})
    setPreview(undefined)
    setError('')
  }
  /** 解析第二份文件到草稿，应用前保留主表和当前项目。 */
  async function selectFile(file?:File) {
    if (!file || !mergeOwnerId || !editor) return
    fileRequest.current?.abort()
    const request=new AbortController()
    fileRequest.current=request
    setReading(true)
    setStagedFile(undefined)
    patch({sheet:'',sheetHeaderIndex:undefined,value:'',extra:'',matchOutputs:undefined,additionalMatchPairs:undefined})
    try {
      const loaded=await dataTask('create',{file,tool:'cleaning',mergeOwnerId},request.signal)
      if(request.signal.aborted)return
      setStagedFile(loaded)
      patch({sheet:loaded.versions[0].id,sheetHeaderIndex:undefined,value:'',extra:'',matchOutputs:undefined,additionalMatchPairs:undefined})
    } catch(cause) {
      if(!request.signal.aborted)setError(cause instanceof Error?cause.message:'文件读取失败。')
    } finally {
      if(!request.signal.aborted)setReading(false)
    }
  }
  function pending() {
    const next = [...plan]
    if (editor) next[editor.index] = editor.q
    return next
  }
  /** 只预览当前步骤，保存时再重放后续步骤，核对坐标始终对应眼前的工作表。 */
  function calculate(next=editor?.q, editing=editor, initial?:Grid) {
    if(!editing||!next)return
    try {
      const before=initial ?? replayQuery(input,plan.slice(0,editing.index),sheets)
      const found:Review={issues:[],duplicates:[]}
      const nextGrid=applyQuery(before,next,sheets,input.date1904,found)
      if(next.action==='removeTailRows') setPage(Math.max(0,Math.ceil((nextGrid.rows.length-1)/20)-1))
      if((initial || !preview) && found.duplicates.length){setGroup(0);setPage(Math.floor((found.duplicates[0].rows[0]-1)/20))}
      setEditor({...editing,q:next});setReview({...found,before});setPreview(nextGrid);setError('')
    } catch(e){setPreview(undefined);setError(e instanceof Error?e.message:'预览失败。')}
  }
  function resolveIssue(item:Issue,value?:string) {
    if(!editor)return
    setManual(undefined)
    const decisions=(editor.q.decisions??[]).filter(d=>d.id!==item.id)
    decisions.push({id:item.id,original:item.original,value})
    setActive(undefined)
    calculate({...editor.q,decisions})
  }
  /** 导出时保留原单元格的日期、时间数值及显示格式。 */
  function exportResult(format:TableFormat){
    const cells:ExportDates['cells']=[...(current.dateCells??[])]
    const formatted = new Set(cells.map(([r,c])=>r*limits.columns+c))
    if(display)current.rows.forEach((row,i)=>{
      if(!i)return
      row.forEach((cell,c)=>{
        if(formatted.has(i*limits.columns+c))return
        const src=current.sourceRows[i-1],original=current.sourceColumns?.[c] ?? c,pattern=display.format(src,original,cell)
        if(pattern)cells.push([i,c,pattern,display(src,original,cell)!])
      })
    })
    onExport(current.rows,format,cells.length?{date1904:input.date1904,cells}:undefined)
  }
  function applyPreview(){
    try {
      const steps=pending(), output=replayQuery(input,steps,sheets,!!recoveryIssue)
      void save(steps,output)
    }catch(e){setError(e instanceof Error?e.message:'后续步骤无法应用。')}
  }
  async function save(next: Query[], output: Grid) {
    if (saveLock.current || locked || parentReview) return
    saveLock.current = true
    setSaving(true)
    try {
      await onSave(next,output,stagedFile)
      setStagedFile(undefined)
      setPreview(undefined); setEditor(null); setError('')
    } catch(e) { setError(e instanceof Error ? e.message : '保存失败，请重试。') }
    finally { saveLock.current = false; setSaving(false) }
  }
  async function remove(index: number) {
    const next = plan.filter((_,i) => i !== index)
    try {
      const output = replayQuery(input,next,sheets,!!recoveryIssue)
      if (window.confirm('移除这一步并重新计算后续步骤？')) await save(next,output)
    } catch (e) { setError(e instanceof Error ? e.message : '后续步骤仍在使用该字段。') }
  }
  const q = editor?.q, names = editor?.headers ?? []
  const filterInput = editor?.before ?? current
  const dateFields = useMemo(()=>q?.action==='group' ? calendarColumns(filterInput,q.columns) : [],[filterInput,q?.action,q?.columns])
  const dateField = q?.calendarGroup?.column ?? dateFields[0]
  const tool = q && (isContactCheck(q.action) ? contactTools[q.action] : q.action)
  const feedback = useMemo(()=>checking && preview && q ? previewFeedback(checking.before,preview,q,checking) : undefined,[checking,preview,q])
  const splitStart = q?.action === 'split' && preview && checking
    ? checking.before.headers.indexOf(q.columns[0]) + Number(q.keepOriginal !== false) : -1
  const splitWidth = splitStart >= 0 && preview && checking
    ? preview.headers.length - checking.before.headers.length + Number(q?.keepOriginal === false) : 0
  const firstChange = useRef<HTMLTableCellElement | null>(null)
  function locateChange(){
    if(!feedback?.first)return
    setPage(Math.floor((feedback.first-1)/20))
    requestAnimationFrame(()=>{
      firstChange.current?.scrollIntoView({block:'nearest',inline:'nearest'})
      firstChange.current?.focus({preventScroll:true})
    })
  }
  const columnLayout = q?.action === 'keepColumns' || q?.action === 'orderColumns'
  const matching = q?.action === 'tables' && q.mode === 'match'
  const outputs = matching ? matchOutputs(q) : []
  const matchStart = matching && preview && checking ? checking.before.headers.length : -1
  const pairs = matching ? matchPairs(q) : []
  function changePairs(updated:[string,string][]) {
    const [[left,right], ...additionalMatchPairs] = updated
    patch({columns:left ? [left] : [],value:right,additionalMatchPairs})
  }
  function setPair(index:number, side:0|1, value:string) {
    const updated = pairs.map(([left,right],i):[string,string] => i !== index ? [left,right]
      : side === 0 ? [value,right] : [left,value])
    changePairs(updated)
  }
  const other = otherSheets.find(s => s.id === q?.sheet)
  const otherNames = useMemo(()=>other ? gridOf(withSheetHeader(other,q?.sheetHeaderIndex??0)).headers : [],[other,q?.sheetHeaderIndex])
  const choices = (fields: string[]) => <><option value="">请选择</option>{fields.map(name => <option key={name}>{name}</option>)}</>
  return <section className="jq-workbench card" aria-label="表格工作台">
    <div className="jq-bar">
      <div className="jq-tools">{multi.map(action => <button type="button" className="secondary" key={action}
        disabled={locked || !!editor || !!recoveryIssue} onClick={() => open(action)}>{queryLabels[action]}</button>)}
        {toolGroups.map(group => <WorkbenchPopover key={group.label} className="jq-tool-group" label={group.label}
          disabled={locked || !!editor || !!recoveryIssue} trigger={<>{group.label}<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg></>}>
          {close => group.actions.map(action => <button type="button" className="secondary" key={action}
            onClick={() => {close(); open(action)}}>{queryLabels[action]}</button>)}
        </WorkbenchPopover>)}</div>
      <div className="jq-more">
        <WorkbenchPopover className="jq-step-list" label={`步骤（${plan.length}）`} trigger={`步骤（${plan.length}）`}>
          {close => <><strong>已应用步骤</strong>
            {!plan.length && <p>暂无步骤</p>}
            <ol>{plan.map((step,i) => <li key={i}>
              <span>{i+1}. {stepTitle(step)} · {step.action==='removeTailRows' ? step.value+' 行' : step.columns.join('、') || step.target}</span>
              <button type="button" className="secondary" disabled={locked || !!editor || !!parentReview}
                onClick={() => {close(); open(step.action,undefined,i)}}>编辑</button>
              <WorkbenchPopover className="jq-step-more" label={`第 ${i+1} 步更多操作`} trigger="⋯" disabled={locked || !!editor || !!parentReview}>
                {dismiss => <button type="button" className="secondary" onClick={() => {dismiss(); close(); void remove(i)}}>移除</button>}
              </WorkbenchPopover>
            </li>)}</ol>
          </>}
        </WorkbenchPopover>
        <TableExport label="导出" disabled={locked || !!editor || loadingFormats || !!recoveryIssue} onExport={exportResult} /></div>
    </div>
    {recovery}
    {recoveryIssue && <p className="jx-clean-error" role="alert">历史计算结果待核对：{recoveryIssue}。{parentReview?'请先核对上游版本。':'请在「步骤」中复核后应用。'}</p>}
    {editor && q && <fieldset className="jq-editor" disabled={locked} aria-labelledby="jq-editor-title">
      <strong id="jq-editor-title">{isContactCheck(q.action) ? queryLabels[contactTools[q.action]] : stepTitle(q)}{!multi.includes(q.action) && !columnLayout && q.columns.length===1 && ' · '+q.columns[0]}</strong>
      <div className="jq-editor-layout" data-wide-fields={matching || columnLayout || undefined} data-feedback={feedback ? true : undefined}>
      <div className="jq-fields">
      {(q.action === 'keepColumns' || q.action === 'orderColumns') &&
        <ColumnLayoutEditor action={q.action} names={names} columns={q.columns} onChange={columns => patch({columns})}/>}
      {q.action==='manual' && <span>点击要修改的单元格</span>}
      {q.action==='saved' && q.rules?.map((rule,i)=><StepEditor key={rule.id} headers={names} disabled={locked} step={rule}
        onChange={updated=>patch({rules:q.rules!.map((original,j)=>j===i?updated:original)})}/>)}
      {['combine','unique','group','markDuplicates'].includes(q.action) && <div className="jq-field">
        <span>{q.action==='combine'?'要合并的列':q.action==='group'?'分组依据':'选择列'}</span>
        <WorkbenchPopover className="jq-picker" label={q.action==='combine'?'要合并的列':q.action==='group'?'分组依据':'选择列'}
          trigger={<><span>{q.columns.join(q.action==='combine'?' → ':'、') || '请选择'}</span><span aria-hidden="true">⌄</span></>}>
          {() => names.map(name => <label key={name}><input type="checkbox" checked={q.columns.includes(name)}
            onChange={e => patch({columns:e.target.checked ? [...q.columns,name] : q.columns.filter(n => n!==name),
              ...(!e.target.checked && q.calendarGroup?.column===name && {calendarGroup:undefined})})}/>{name}</label>)}
        </WorkbenchPopover>
      </div>}
      {q.action==='group' && dateField && <label>分组粒度<select value={q.calendarGroup?.unit??'raw'} onChange={e=>{
        const unit=e.target.value
        patch({calendarGroup:unit==='day'||unit==='month'?{column:dateField,unit}:undefined})
      }}><option value="raw">原值</option><option value="day">按天</option><option value="month">按月</option></select></label>}
      {q.calendarGroup && dateFields.length>1 && <label>日期字段<select value={dateField} onChange={e=>
        patch({calendarGroup:{column:e.target.value,unit:q.calendarGroup!.unit}})}>{dateFields.map(name=><option key={name}>{name}</option>)}</select></label>}
      {tool && modes[tool] && <label>{tool==='dateOffset'?'方向':tool==='group'?'统计方式':tool==='split'?'分隔符':'方式'}<select
        value={isContactCheck(q.action) ? q.action : q.mode} onChange={e=>{
          const mode=e.target.value
          patch(isContactCheck(mode) ? {action:mode,mode:''} : {action:tool,mode,...(tool==='split' && {outputNames:undefined}),
            ...(tool==='filter' && {filterValues:mode==='equals'?[]:undefined,filterDisplay:true,value:''}),
            ...(tool==='tables' && {columns:[],value:'',extra:'',matchOutputs:undefined,additionalMatchPairs:undefined})})
        }}>
        {modes[tool].map(([key,text])=><option key={key} value={key}>{text}</option>)}</select></label>}
      {q.action==='split' && <>
        {q.mode==='custom' && <label>自定义分隔符<input value={q.value} onChange={e=>patch({value:e.target.value,outputNames:undefined})}/></label>}
        <label className="jq-keep-original"><input type="checkbox" checked={q.keepOriginal!==false}
          onChange={e=>patch({keepOriginal:e.target.checked})}/>保留原列</label>
      </>}
      {q.action==='formula' && <><div className="jq-formula">
        <select aria-label="插入字段" value="" onChange={e=>patch({value:q.value+'['+e.target.value.replaceAll(']',']]')+']'})}>
          <option value="">插入字段</option>{names.map(name=><option key={name}>{name}</option>)}</select>
        {['+','-','*','/','(',')'].map((op,i)=><button type="button" className="secondary" key={op} onClick={()=>patch({value:q.value+op})}>{['+','−','×','÷','(',')'][i]}</button>)}
        </div><label className="jq-expression">公式<input value={q.value} onChange={e=>patch({value:e.target.value})} placeholder="[数量] * [单价]" /></label></>}
      {q.action==='filter' && q.mode==='equals' && <FilterValuePicker grid={filterInput} column={q.columns[0]}
        values={q.filterValues ?? [q.value]} change={filterValues=>patch({filterValues,filterDisplay:true})}/>}
      {q.action==='removeTailRows' && <label className="jq-tail-count">删除行数<input type="number" min="1" step="1"
        value={q.value} onChange={e=>patch({value:e.target.value})}/></label>}
      {q.action==='dateOffset' && <label>天数<input type="number" min="0" step="1" value={q.value}
        onChange={e=>patch({value:e.target.value})}/></label>}
      {(q.action==='replace' || q.action==='combine' || (q.action==='filter' && ['contains','notContains'].includes(q.mode))) &&
        <label>{q.action==='combine'?'分隔符':q.action==='replace'?'查找文字':'筛选值'}<input value={q.value} onChange={e=>patch({value:e.target.value})}/></label>}
      {q.action==='fillValue' && <label>填充值（文本）<input value={q.value} onChange={e=>patch({value:e.target.value})}/></label>}
      {q.action==='replace' && <label>替换为<input value={q.extra} onChange={e=>patch({extra:e.target.value})}/></label>}
      {q.action==='group' && q.mode==='sum' && <label>求和列<select value={q.value} onChange={e=>patch({value:e.target.value})}>{choices(names)}</select></label>}
      {q.action==='tables' && <><label>另一张表<select value={q.sheet} onChange={e=>patch({sheet:e.target.value,sheetHeaderIndex:sheets.find(s=>s.id===e.target.value)?.cleaningHeaderIndex,value:'',extra:'',matchOutputs:undefined,additionalMatchPairs:undefined})}>
        <option value="">选择工作表</option>{otherSheets.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        {mergeOwnerId && <>
          <input ref={fileInput} type="file" accept=".xlsx,.xls,.csv" aria-label={matching?'选择匹配文件':'选择追加文件'} hidden
            onChange={e=>{const file=e.target.files?.[0];e.target.value='';void selectFile(file)}}/>
          <button type="button" className="secondary" onClick={()=>fileInput.current?.click()}>{reading?'正在读取…':'从文件选择'}</button>
        </>}
        {!other && !mergeOwnerId && <span>请导入含两张工作表的工作簿。</span>}
        {matching && <div className="jq-match-config">
          <div className="jq-match-pairs">
            <span>本表匹配列</span><span/><span>对方匹配列</span><span/>
            {pairs.map(([left,right],i) => <Fragment key={i}>
              <select aria-label={'本表匹配列 '+(i+1)} value={left} onChange={e=>setPair(i,0,e.target.value)}>{choices(names)}</select>
              <span aria-hidden="true">=</span>
              <select aria-label={'对方匹配列 '+(i+1)} value={right} onChange={e=>setPair(i,1,e.target.value)}>{choices(otherNames)}</select>
              {i === 0 ? <span/> : <button type="button" className="secondary" aria-label={'移除第 '+(i+1)+' 组条件'}
                onClick={()=>changePairs(pairs.filter((_,index)=>index!==i))}>×</button>}
            </Fragment>)}
            <button type="button" className="jq-add-condition" disabled={pairs.length>=limits.columns}
              onClick={()=>changePairs([...pairs,['','']])}>＋ 添加匹配条件</button>
          </div>
          <div className="jq-field">
            <span>带入字段</span>
            <WorkbenchPopover className="jq-picker" label="带入字段" disabled={!otherNames.length || locked}
              trigger={<><span>{outputs.map(([field])=>field).join('、') || '请选择'}</span><span aria-hidden="true">⌄</span></>}>
              {()=>otherNames.map(field=><label key={field}><input type="checkbox"
                checked={outputs.some(([name])=>name===field)}
                onChange={e=>{
                  const selected:[string,string][] = e.target.checked
                    ? [...outputs,[field,nextMatchTitle(field,[...names,...outputs.map(([,title])=>title)])]]
                    : outputs.filter(([name])=>name!==field)
                  patch({matchOutputs:selected,extra:'',target:''})
                }}/>{field}</label>)}
            </WorkbenchPopover>
          </div>
        </div>}</>}
      {['formula','combine','group','rename','dateOffset'].includes(q.action) &&
        <label>{q.action==='rename'?'新列名':'结果列名'}<input value={q.target} onChange={e=>patch({target:e.target.value})}/></label>}
      </div>
      {feedback && <div className="jq-feedback" role="status" data-passed={feedback.passed||undefined}>
        <span>{feedback.passed && <span aria-hidden="true">✓ </span>}{feedback.message}</span>
        {feedback.first!==undefined && <button type="button" onClick={locateChange}>定位首处</button>}
      </div>}
      <div className="jq-editor-actions"><button className="secondary" onClick={()=>{if(!result && restored?.length)setDismissedDraft(true);setStagedFile(undefined);setEditor(null);setManual(undefined);setPreview(undefined);setError('')}}>取消</button>
        {preview ? <button onClick={applyPreview}>应用</button> : <button disabled={columnLayout && !q.columns.length} onClick={()=>calculate()}>预览</button>}</div>
      </div>
    </fieldset>}
    {q?.action==='removeTailRows' && preview && checking && <TailRowsPreview before={checking.before}
      first={preview.rows.length} originRow={origin?.r ?? (input.sheetStartRow ? input.sheetStartRow-1 : undefined)} display={display}/>}
    {error && <p role="alert" className="jx-clean-error">{error}</p>}
    {checking && checking.issues.length>0 && <div className="jq-attention" role="status">
      <strong>{checking.issues.length} {q?.action==='date'?'个日期':'处'}待核对</strong>
      <button onClick={()=>locate(active??0)}>定位 {reviewCoordinate(checking.issues[active??0].row,checking.issues[active??0].column)}</button>
      {checking.issues.length>1&&<><button onClick={()=>locate((active??0)-1)}>上一处</button><button onClick={()=>locate((active??-1)+1)}>下一处</button></>}
      <small>{q?.action==='dateOffset'?'未修正的日期，其结果留空':'应用时保留未修正的原值'}</small></div>}
    {duplicate && checking && q && <div className="jq-attention"><strong>重复组 {group+1} / {checking.duplicates.length}</strong>
      <button disabled={!group} onClick={()=>{setGroup(group-1);setPage(Math.floor((checking.duplicates[group-1].rows[0]-1)/20))}}>上一组</button>
      <button disabled={group+1>=checking.duplicates.length} onClick={()=>{setGroup(group+1);setPage(Math.floor((checking.duplicates[group+1].rows[0]-1)/20))}}>下一组</button>
      <label>保留记录 <select value={q.keepRows?.find(d=>d.key===duplicate.key)?.id??rowKey(visible,duplicate.rows[0])} onChange={e=>{
        const id=Number(e.target.value)
        calculate({...q,keepRows:[...(q.keepRows??[]).filter(d=>d.key!==duplicate.key),{key:duplicate.key,id}]})
        const row=duplicate.rows.find(r=>rowKey(visible,r)===id)!
        setPage(Math.floor((row-1)/20))
      }}>{duplicate.rows.map(r=><option value={rowKey(visible,r)} key={r}>{coordinate(r,visible.headers.indexOf(q.columns[0]))} · {visible.rows[r].slice(0,3).join(' / ')}</option>)}</select></label>
      <small>应用后移除 {visible.rows.length-preview!.rows.length} 条</small></div>}
    {manual && q?.action==='manual' && <IssueEditor key={'manual-'+manual.id} issue={manual} location={coordinate(manual.row,manual.column)}
      serial={String(visible.rows[manual.row][visible.headers.indexOf('序号')]??'')} q={q} date1904={input.date1904}
      resolve={value=>value===undefined?setManual(undefined):resolveIssue(manual,value)} close={()=>setManual(undefined)}/>}
    {issue && q && <IssueEditor key={issue.id} issue={issue} location={(coordinate(issue.row,issue.column).startsWith('结果')?'':'原表 ')+coordinate(issue.row,issue.column)}
      serial={String(visible.rows[issue.row][visible.headers.indexOf('序号')]??'')} q={q} date1904={input.date1904}
      resolve={value=>resolveIssue(issue,value)} close={()=>setActive(undefined)}/>}
    <DataPreview rows={visible.rows}
      footer={totals.size > 0 && <tr>{visible.headers.map((name,i)=><td key={name}>
        {i === 0 && <strong>合计（{visible.rows.length-1} 行）</strong>}{totals.get(i)}
      </td>)}</tr>} pagination={{page,change:n=>{setPage(n);setActive(undefined);setManual(undefined)}}}
      rowClass={row=>peers.has(row)?'jq-duplicate-row':feedback?.appendedFrom && row>=feedback.appendedFrom?'jq-added-row':undefined}
      cellProps={(row,column)=>{
        if(!checking || !q || !feedback)return
        if((q.action==='dateOffset' || q.action==='formula') && column===feedback.header)return {className:'jq-split-result'}
        if(splitStart>=0 && column>=splitStart && column<splitStart+splitWidth)return {className:'jq-split-result'}
        const next=visible.rows[row][column]??null
        if(feedback.marked && column===feedback.header && next==='重复')return {className:'jq-changed'}
        if(column!==feedback.column)return
        const original=checking.before.rows[row][column]??null
        if(next===original)return
        const source=visible.sourceRows[row-1]
        const title=changeDescription(original,next,q.action,display?.(source,visible.sourceColumns?.[column]??column,original),display?.(source,visible.sourceColumns?.[column]??column,next))
        return {className:'jq-changed',title,tabIndex:0,ref:row===feedback.first?firstChange:undefined}
      }}
      renderCell={(row,column,cell)=>{
        const item=issues.get(row)
        const text=appendedText.get(row*limits.columns+column)??display?.(visible.sourceRows[row-1],visible.sourceColumns?.[column]??column,cell)??(visible.headers[column]===defaultTotal && typeof cell==='number' ? formatTotal(cell) : String(cell??''))
        if(q?.action==='manual' && visible.headers[column]===q.columns[0]){
          const original=(checking?.before??manualInput??current).rows[row]?.[column]??null
          return <button className="jq-editable" id={'jq-issue-'+row} onClick={()=>setManual({row,column,id:rowKey(visible,row),original,reason:''})}>{text||'空白'}</button>
        }
        if(!item || item.column!==column)return text
        return <button id={'jq-issue-'+row} className="jq-issue-cell" onClick={()=>locate(checking!.issues.indexOf(item))}>{text||'空白'} <span>✎</span></button>
      }} renderHeader={(i,cell)=>{
      const outputStart = matchStart >= 0 ? matchStart : splitStart
      const outputCount = matchStart >= 0 ? outputs.length : splitWidth
      if(editor && preview && outputStart>=0 && i>=outputStart && i<outputStart+outputCount){
        const offset=i-outputStart
        const titles=matching ? outputs.map(([,title])=>title)
          : editor.q.outputNames ?? preview.headers.slice(outputStart,outputStart+outputCount)
        return <div className="jq-split-result jq-split-heading"><input aria-label={'第 '+(offset+1)+' 个结果列名'}
          disabled={locked} value={titles[offset]} onChange={e=>{
            const title=e.target.value
            const change=matching
              ? {matchOutputs:outputs.map(([field,old],j):[string,string]=>[field,j===offset?title:old])}
              : {outputNames:titles.map((old,j)=>j===offset?title:old)}
            setEditor({...editor,q:{...editor.q,...change}})
            setError('')
          }}/></div>
      }
      const label = visible.headers[i]
      const raw = String(cell ?? '').trim()
      const warning = !raw ? '表头为空' : visible.rows[0].some((v,j)=>j!==i && String(v??'').trim()===raw) ? '表头重名' : ''
      return <button type="button" className="jq-col" disabled={locked || !!editor || !!recoveryIssue} aria-label={label+' 列操作'}
        data-changed={(!inspectingDate && i===feedback?.header) || (q?.action==='orderColumns' && checking && checking.before.headers[i]!==label) || undefined} data-warning={warning||undefined} title={warning || undefined} aria-expanded={menu?.column===label} onClick={e=>{
          trigger.current=e.currentTarget
          const box=e.currentTarget.getBoundingClientRect()
          setMenu({column:label,right:box.right,bottom:box.bottom})
        }}><span className="jq-col-name">{label}{warning && <small title={warning}> ⚠</small>}</span>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/></svg>
      </button>}}/>
    {menu && <ColumnMenu column={menu.column} anchor={menu}
      totalShown={totals.has(visible.headers.indexOf(menu.column))} toggleTotal={()=>toggleTotal(menu.column)}
      rename={!String(visible.rows[0][visible.headers.indexOf(menu.column)]??'').trim() || visible.rows[0].filter(v=>String(v??'').trim()===String(visible.rows[0][visible.headers.indexOf(menu.column)]??'').trim()).length>1}
      choose={action=>open(action,menu.column)} close={()=>setMenu(undefined)}/>}
  </section>
}
