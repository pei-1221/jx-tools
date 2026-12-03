import {defaultAttendance, sourceForVersion, type Project, type Tool} from '../domain/project.ts'
import {sameSpace, type ProjectSpace} from '../domain/local-project.ts'

type Module = 'attendance' | 'cleaning' | 'statistics'
type OpenGuest = {space:ProjectSpace; project:Project; tool:Module; adopt:(next:Project)=>void}
let open:OpenGuest | undefined

/** 只登记当前标签页已打开的表，卸载、路由变化或切换身份即撤销。 */
export function registerGuest(record: OpenGuest) {
  open=record
  return ()=>{if(open===record)open=undefined}
}
export function activeGuest(space:ProjectSpace) {
  return !space.owner && open && sameSpace(open.space,space) ? open : undefined
}

/** 划分主文件及其关联工作簿，保留其他游客文件及各自的本地数据。 */
export function partitionGuest(project:Project,tool:Module) {
  const src=sourceForVersion(project,project.modules[tool].inputId)
  const sources=project.sources
  if(!sources?.length)throw Error('请先在本机恢复项目后再登录。')
  const included=new Set([src.id])
  for(const v of project.versions)if(v.mergeOwnerId===src.id&&v.sourceId)included.add(v.sourceId)
  function subset(take:boolean):Project|undefined {
    const files=sources!.filter(f=>included.has(f.id)===take)
    if(!files.length)return
    const main=take?src:files[0]
    const versions=project.versions.filter(v=>included.has(sourceForVersion(project,v.id).id)===take)
    const ids=new Set(versions.map(v=>v.id))
    const first=versions.find(v=>v.sourceId===main.id)!
    const modules={...project.modules}
    if(!ids.has(modules.cleaning.inputId))modules.cleaning={inputId:'',config:{trimColumn:-1,deduplicate:true}}
    if(!ids.has(modules.attendance.inputId))modules.attendance=defaultAttendance({...first,id:'',rows:[]})
    for(const key of ['statistics','chart'] as const)if(!ids.has(modules[key].inputId))modules[key]={inputId:'',config:{group:'',amount:''}}
    let lastTool:Tool=take?tool:project.lastTool
    if(!modules[lastTool].inputId)lastTool=(Object.keys(modules) as Tool[]).find(k=>modules[k].inputId)||'cleaning'
    if(!modules[lastTool].inputId)modules.cleaning={inputId:first.id,config:{trimColumn:-1,deduplicate:true}}
    return {version:project.version,id:take?project.id:crypto.randomUUID(),revision:project.revision+1,fileName:main.fileName,bytes:main.bytes,sources:files,versions,modules,lastTool,
      sheetName:versions.find(v=>v.id===modules[lastTool].inputId)?.sheetName??first.sheetName,
      cleaningReviews:project.cleaningReviews?.filter(r=>ids.has(r.sourceVersionId))}
  }
  return {current:subset(true)!, remaining:subset(false)}
}
