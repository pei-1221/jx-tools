import { bindVersion, resultVersion, type DataVersion, type Project } from '../domain/project.ts'

/** 选择原表中的表头，保留其后各行的来源坐标，日期显示映射同步平移。 */
export function withSheetHeader(source:DataVersion,index:number):DataVersion {
  if (index===0) return source
  if (source.kind!=='source' || !Number.isSafeInteger(index) || index<0 || index>=source.rows.length)
    throw new Error('请选择工作表中有效的表头行。')
  const header=[...source.rows[index]]
  if (!header.some(/* 判断候选表头是否至少有一个有效字段。 */ cell=>String(cell??'').trim())) throw new Error('空白行不能作为表头。')
  const dateCells:NonNullable<DataVersion['dateCells']>=[]
  for (const [row,col,format,text] of source.dateCells??[]) {
    if (row===index) header[col]=text
    if (row>index) dateCells.push([row-index,col,format,text])
  }
  return {...source,rows:[header,...source.rows.slice(index+1)],sourceRows:source.sourceRows.slice(index),dateCells}
}

/** 表头版本是清洗的输入；历史清洗仍使用各自创建时的表头。 */
export function headerIndex(version:DataVersion) {
  return (version.operation?.config as {headerIndex?:number}|undefined)?.headerIndex
}

/** 从结果向上找到它实际使用的表头，历史版本与当前偏好相互独立。 */
export function activeHeaderIndex(versions:DataVersion[], input:DataVersion) {
  let version:DataVersion|undefined=input
  while (version && version.kind!=='source') {
    const index=headerIndex(version)
    if (index!==undefined) return index
    const parent:string|undefined=version.parentId
    version=versions.find(/* 沿父版本编号寻找对应工作表。 */ v=>v.id===parent)
  }
  return 0
}

/** 同张表重复选择同一行时复用已保存的输入版本。 */
export function preferredHeader(versions:DataVersion[],source:DataVersion) {
  return versions.find(/* 查找已存在的指定表头版本。 */ v=>v.parentId===source.id && headerIndex(v)!==undefined && headerIndex(v)===source.cleaningHeaderIndex)??source
}

/** 仅切换本模块的输入并记住工作表偏好，保留历史结果供切换。 */
export function selectSheetHeader(project:Project, source:DataVersion, index:number):Project {
  let versions=project.versions.map(/* 仅为当前工作表更新表头设置。 */ v=>v.id===source.id?{...source,cleaningHeaderIndex:index}:v)
  let input=preferredHeader(versions,versions.find(/* 重新取得带新表头设置的源版本。 */ v=>v.id===source.id)!)
  if (index && input.id===source.id) {
    const view=withSheetHeader(source,index)
    input=resultVersion(source,'cleaning',view.rows,'cleaning',{headerIndex:index},'指定表头行')
    input.label='表头 · '+view.rows[0].filter(/* 核对表头是否含可用字段。 */ v=>v!=null && v!=='').slice(0,3).join('、').slice(0,80)
    input.sourceRows=view.sourceRows
    input.dateCells=view.dateCells
    versions=[...versions,input]
  }
  const bound=bindVersion({...project,versions},'cleaning',input.id)
  return {...bound,modules:{...bound.modules,cleaning:{inputId:input.id,config:bound.modules.cleaning.config}}}
}
