import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import ts from 'typescript'
import { runtimeLicenses } from './runtime-licenses.mjs'
const root = fileURLToPath(new URL('../', import.meta.url))
const output = path.join(root, 'dist-help-function')
const files = ['statistics-guide/content.ts', 'cleaning/guide-document.ts', 'help-admin/model.ts', 'help-admin/server/service.ts', 'help-admin/server/png.ts', 'help-admin/server/database-response.ts', 'help-admin/server/index.ts', 'attendance/help-content.ts', 'attendance/scenario-content.ts']
for (const file of files) {
  const source = await fs.readFile(path.join(root, 'src', file), 'utf8')
  const result = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true, rewriteRelativeImportExtensions: true } })
  const target = path.join(output, file.replace(/\.ts$/, '.js'))
  await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, result.outputText)
}
await fs.writeFile(path.join(output, 'index.js'), "exports.main = require('./help-admin/server/index.js').main\n")
await fs.rm(path.join(output, 'index.cjs'), { force: true })
for (const name of ['package.json', 'package-lock.json']) await fs.copyFile(path.join(root, 'cloudfunctions/help-content', name), path.join(output, name))
await fs.writeFile(path.join(output, 'THIRD-PARTY-LICENSES.txt'), await runtimeLicenses(path.join(root, 'cloudfunctions/help-content/package-lock.json')))
process.stdout.write('Built CloudBase function in dist-help-function; no deployment performed.\n')
