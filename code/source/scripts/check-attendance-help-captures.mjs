import { existsSync, readFileSync } from 'node:fs'
import process from 'node:process'
import { createHash } from 'node:crypto'
import { helpArticles } from '../src/attendance/help-content.ts'
const root = new URL('../src/attendance/help-shots/', import.meta.url)
const manifestPath = new URL('manifest.json',root)
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath,'utf8')) : {captured:[]}
const ids = [...new Set(helpArticles.flatMap(a=>a.steps.map(s=>s.shot)))]
const missing = ids.filter(id=>!existsSync(new URL(id+'.png',root))||!manifest.captured.some(s=>s.id===id))
const invalid = ids.filter(id=> {
  if(missing.includes(id))return false
  const shot=manifest.captured.find(s=>s.id===id)
  const bytes=readFileSync(new URL(id+'.png',root))
  return bytes.subarray(1,4).toString()!=='PNG'||bytes.readUInt32BE(16)!==1440||bytes.readUInt32BE(20)!==1000||shot.sha256!==createHash('sha256').update(bytes).digest('hex')||!shot.selector||!shot.capturedAt
})
const sourceValid=/^[a-f0-9]{40}$/.test(manifest.sourceCommit??'')&&manifest.syntheticDataOnly===true&&!!manifest.browser
const ready=!missing.length&&!invalid.length&&sourceValid&&!manifest.errors?.length
process.stdout.write(JSON.stringify({operations:helpArticles.reduce((n,a)=>n+a.steps.length,0),requiredScenes:ids.length,missing,invalid,sourceValid,errors:manifest.errors??[],ready},null,2)+'\n')
if(!ready)process.exitCode=1
