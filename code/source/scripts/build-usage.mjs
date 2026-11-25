import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { runtimeLicenses } from './runtime-licenses.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = path.join(root, 'dist-usage')
const fn = path.join(output, 'function')
// 移除上次构建遗留的旧统计页面，避免发布包再次带入该入口。
await fs.rm(path.join(output, 'jx-usage-admin'), {recursive:true, force:true})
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
