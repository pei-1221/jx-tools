import { useEffect, useState } from 'react'
import { dataTask } from '../workers/client'
import type { DateDisplayLookup } from '../domain/spreadsheet'

/** 取得源工作表日期在清洗界面中的显示值。 */
export function useDateDisplay(bytes: Uint8Array | undefined, name: string, sheet: string) {
  const [result, setResult] = useState<{ bytes: Uint8Array; name: string; sheet: string; lookup?: DateDisplayLookup & {origin:{r:number;c:number}; format:(row:number,col:number,cell:unknown)=>string|undefined} }>()
  useEffect(/* 数据源或工作表变化时重建日期显示索引。 */ () => {
    if (!bytes || !/\.xlsx?$/i.test(name)) return
    const controller = new AbortController()
    void dataTask('dates', { bytes, name, sheet }, controller.signal).then(/* 成功返回后，更新结果。 */ dates => {
      if (controller.signal.aborted) return
      if (!dates) { setResult({bytes,name,sheet}); return }
      /** 按单元格位置查找原始日期显示信息。 */
      const lookup: DateDisplayLookup = (row, column, cell) => {
        const display = dates.dates.get(column)?.get(row)
        return display && display.value === cell ? display.text : undefined
      }
      setResult({ bytes, name, sheet, lookup:Object.assign(lookup,{origin:dates.origin,format:/* 核对来源值后返回该单元格的原始格式。 */ (row:number,col:number,value:unknown)=>{
        const entry=dates.dates.get(col)?.get(row)
        return entry?.value===value?entry?.format:undefined
      }}) })
    }, /* 原始日期格式无法恢复时继续使用普通单元格显示。 */ () => { if (!controller.signal.aborted) setResult({bytes,name,sheet}) })
    return /* 离开当前数据源后取消旧格式任务。 */ () => controller.abort()
  }, [bytes, name, sheet])
  const current = result && result.bytes === bytes && result.name === name && result.sheet === sheet ? result : undefined
  return { display: current?.lookup, loading: !!bytes && /\.xlsx?$/i.test(name) && !current }
}
