import fs from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import ts from 'typescript'
import { runtimeLicenses } from './runtime-licenses.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = path.join(root, 'dist-usage')
if (!process.env.VITE_HELP_ENV_ID) throw Error('请设置现有 CloudBase 环境 ID（VITE_HELP_ENV_ID）')
const fn = path.join(output, 'function')
const panel = path.join(output, 'jx-usage-admin')
await fs.mkdir(fn, {recursive:true})
for (const file of ['src/usage-stats/function.ts', 'src/usage-stats/handler.ts', 'src/usage-stats/service.ts', 'server/usage-event.ts']) {
  const source = await fs.readFile(path.join(root,file),'utf8')
  const target = path.join(fn,file.replace(/\.ts$/,'.js'))
  const js = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,esModuleInterop:true,rewriteRelativeImportExtensions:true}})
  await fs.mkdir(path.dirname(target),{recursive:true})
  await fs.writeFile(target,js.outputText)
}
await fs.writeFile(path.join(fn,'index.js'),"exports.main = require('./src/usage-stats/function.js').main\n")
for (const name of ['package.json','package-lock.json']) {
  const pkg=JSON.parse(await fs.readFile(path.join(root,'cloudfunctions/help-content',name),'utf8'))
  pkg.name='jx-attendance-usage'
  if(pkg.packages)pkg.packages[''].name=pkg.name
  await fs.writeFile(path.join(fn,name),JSON.stringify(pkg,null,2)+'\n')
}
await fs.writeFile(path.join(fn,'THIRD-PARTY-LICENSES.txt'),await runtimeLicenses(path.join(root,'cloudfunctions/help-content/package-lock.json')))
await build({root,configFile:false,base:'./',build:{outDir:panel,emptyOutDir:true,license:{fileName:'assets/THIRD-PARTY-LICENSES.txt'},rollupOptions:{input:path.join(root,'usage-admin.html')}}})
await fs.rename(path.join(panel,'usage-admin.html'),path.join(panel,'index.html'))
