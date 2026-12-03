import type { DataVersion, Project } from './domain/project'
import { resultVersion, sourceForVersion } from './domain/project'
import { dataTask } from './workers/client'
import type { Cell, DateDisplayLookup } from './domain/spreadsheet'
import type { ProjectSpace } from './domain/local-project'

type Props = {
  project: Project
  input: DataVersion
  file: string
  owner: string | null
  edit: (change: (project: Project) => Project) => void
  login: () => Promise<ProjectSpace | undefined>
}
type ReportSettings = {input:string; state:unknown; widths:unknown}
type Host = {
  input: DataVersion
  file: string
  owner: string | null
  legacy?: {group:string;amount:string}
  saved?: unknown
  continueAction?:string
  loadSourceDateDisplay:()=>Promise<DateDisplayLookup | undefined>
  login:(action:string)=>void
  save:(settings:ReportSettings,grid:Cell[][],group:number,amount:number)=>void
}
let pending: { input:string; project:string; action:string } | undefined
export function StatisticsFrame({project,input,file,owner,edit,login}:Props) {
  function load(frame: HTMLIFrameElement) {
    const view = frame.contentWindow as (Window & {openStatistics:(host:Host)=>void}) | null
    if (!view) return
    const resume=owner && pending?.input===input.id && pending.project===project.id ? pending.action : undefined
    if (owner) pending=undefined
    let dateDisplay: Promise<DateDisplayLookup | undefined> | undefined
    const controller = new AbortController()
    view.addEventListener('pagehide', () => controller.abort(), {once:true})
    async function readSourceDates(): Promise<DateDisplayLookup | undefined> {
      const columns = (input.operation?.config as {sourceColumns?:number[]} | undefined)?.sourceColumns
      if (input.kind !== 'source' && !(input.kind === 'cleaning' && Array.isArray(columns))) return
      const source = sourceForVersion(project, input.id)
      if (!/\.xlsx?$/i.test(source.fileName)) return
      const entries = await dataTask('dates', {bytes:source.bytes, name:source.fileName, sheet:input.sheetName}, controller.signal)
      if (!entries) return
      return (sourceRow, column, value) => {
        const originalColumn = input.kind === 'source' ? column : columns?.[column]
        if (sourceRow < 1 || originalColumn === undefined || originalColumn < 0) return
        const cell = entries.dates.get(originalColumn)?.get(sourceRow)
        return cell && cell.value === value ? cell.text : undefined
      }
    }
    view.openStatistics({
      file, input, owner, legacy:project.modules.statistics.config, saved:project.modules.statistics.config.report, continueAction:resume,
      loadSourceDateDisplay() {
        return dateDisplay ??= readSourceDates().catch(() => undefined)
      },
      login(action) {
        const intent={action,input:input.id,project:project.id}
        pending=intent
        void login().then(space=>{if(!space && pending===intent)pending=undefined})
      },
      save(settings,grid,group,amount) {
        if (!frame.isConnected) return
        edit(current=>{
          const previous=current.modules.statistics
          if(current.id!==project.id || previous.inputId!==input.id)throw Error('统计数据源已切换，请重新打开报表。')
          const config={...previous.config,group:String(group),amount:String(amount),report:settings}
          const old=current.versions.find(v=>v.id===previous.resultId)
          const same=old && JSON.stringify(old.rows)===JSON.stringify(grid)
          const result=grid.length ? (same?old:resultVersion(input,'statistics',grid,'statistics',config,'统计工作台')) : undefined
          return {...current,lastTool:'statistics',versions:result&&!same?[...current.versions,result]:current.versions,
            modules:{...current.modules,statistics:{...previous,config,resultId:result?.id}}}
        })
      }
    })
    const page=view.document.getElementById('statsPage')
    if(page){
      const resize=()=>{frame.style.height=Math.max(540,page.offsetHeight+24)+'px'}
      const observer=new ResizeObserver(resize)
      observer.observe(page)
      view.addEventListener('pagehide',()=>observer.disconnect(),{once:true})
      resize()
    }
  }
  return <iframe title="数据统计工作台" src="statistics/index.html" style={{display:'block',width:'100%',height:540,border:0}} onLoad={e=>load(e.currentTarget)} />
}
