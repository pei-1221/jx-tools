import { existsSync, readFileSync } from 'node:fs'
import process from 'node:process'
import { helpArticles } from '../src/attendance/help-content.ts'
const root = new URL('../src/attendance/help-shots/', import.meta.url)
const manifestPath = new URL('manifest.json',root)
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath,'utf8')) : {captured:[]}
const ids = [...new Set(helpArticles.flatMap(a=>a.steps.map(s=>s.shot)))]
const missing = ids.filter(id=>!existsSync(new URL(id+'.png',root))||!manifest.captured.some(s=>s.id===id))
process.stdout.write(JSON.stringify({operations:helpArticles.reduce((n,a)=>n+a.steps.length,0),requiredScenes:ids.length,missing,ready:!missing.length},null,2)+'\n')
if(missing.length)process.exitCode=1
