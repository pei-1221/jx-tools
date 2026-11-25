import fs from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const root = fileURLToPath(new URL('../', import.meta.url))
const output = path.join(root, 'dist-usage')
const fn = path.join(output, 'function')
// 移除上次构建遗留的旧统计页面，避免发布包再次带入该入口。
await fs.rm(path.join(output, 'jx-usage-admin'), {recursive:true, force:true})
// 只打包无数据库依赖的兼容入口，避免增量构建夹带旧采集代码。
await fs.rm(fn, {recursive:true, force:true})
await fs.mkdir(fn, {recursive:true})
const source = await fs.readFile(path.join(root,'src/usage-stats/function.ts'),'utf8')
const compiled = ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}})
await fs.writeFile(path.join(fn,'index.js'),compiled.outputText)
// 声明云端 Node 入口格式，并按部署后的入口实测旧客户端两类请求。
await fs.writeFile(path.join(fn, 'package.json'), JSON.stringify({ private: true, type: 'commonjs', main: 'index.js' }) + '\n')
const { main } = createRequire(import.meta.url)(path.join(fn, 'index.js'))
assert.deepEqual(JSON.parse((await main({ httpMethod: 'GET' })).body), { online: false })
assert.deepEqual(JSON.parse((await main({ httpMethod: 'POST' })).body), { accepted: false })
