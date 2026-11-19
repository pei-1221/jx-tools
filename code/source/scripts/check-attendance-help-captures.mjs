import { existsSync, readFileSync } from 'node:fs'
import process from 'node:process'
import { createHash } from 'node:crypto'
import { helpArticles } from '../src/attendance/help-content.ts'
const root = new URL('../src/attendance/help-shots/', import.meta.url)
const manifestPath = new URL('manifest.json',root)
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath,'utf8')) : {captured:[]}
const ids = [...new Set(helpArticles.flatMap(/* 合并所有文章步骤关联的配图标识。 */ a=>a.steps.map(/* 取出当前操作步骤要求的截图标识。 */ s=>s.shot)))]
const missing = ids.filter(/* 同时检查磁盘 PNG 存在且截图清单已收录。 */ id=>!existsSync(new URL(id+'.png',root))||!manifest.captured.some(/* 按场景标识确认清单有同一截图。 */ s=>s.id===id))
const invalid = ids.filter(/* 从已存在图片中找出尺寸或实际文件内容不符合要求的场景。 */ id=> {
  if(missing.includes(id))return false
  const shot=manifest.captured.find(/* 取出与图片编号对应的清单记录。 */ s=>s.id===id)
  const bytes=readFileSync(new URL(id+'.png',root))
  return bytes.subarray(1,4).toString()!=='PNG'||bytes.readUInt32BE(16)!==1440||bytes.readUInt32BE(20)!==1000||shot.sha256!==createHash('sha256').update(bytes).digest('hex')||!shot.selector||!shot.capturedAt
})
const sourceValid=/^[a-f0-9]{40}$/.test(manifest.sourceCommit??'')&&manifest.syntheticDataOnly===true&&!!manifest.browser
const ready=!missing.length&&!invalid.length&&sourceValid&&!manifest.errors?.length
process.stdout.write(JSON.stringify({operations:helpArticles.reduce(/* 累加帮助文章中的操作步骤总数。 */ (n,a)=>n+a.steps.length,0),requiredScenes:ids.length,missing,invalid,sourceValid,errors:manifest.errors??[],ready},null,2)+'\n')
if(!ready)process.exitCode=1
