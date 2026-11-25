import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from '../code/source/node_modules/typescript/lib/typescript.js'

const root = fileURLToPath(new URL('../code/source/', import.meta.url))
const areas = ['src', 'server', 'scripts', 'tests', 'local-test', 'cloudfunctions', 'vite.config.ts', 'eslint.config.js']
const excludedFolders = new Set(['node_modules', 'dist', 'dist-help-function', 'test-results'])
const details = []
/** 递归检查项目自有源码和配置，跳过依赖、类型声明和构建目录。 */
function inspect(entry) {
  const absolute = path.resolve(root, entry)
  if (fs.statSync(absolute).isDirectory()) {
    for (const name of fs.readdirSync(absolute)) {
      if (!excludedFolders.has(name)) inspect(path.join(entry, name))
    }
    return
  }
  if (!/\.[cm]?[jt]sx?$/.test(entry) || /\.d\.ts$/.test(entry)) return
  const content = fs.readFileSync(absolute, 'utf8')
  const file = ts.createSourceFile(entry, content, ts.ScriptTarget.Latest, true)
  /** 统计实际含函数体的节点，保留文件行列，方便逐项核查。 */
  function walk(node) {
    if (ts.isFunctionLike(node) && node.body) {
      const owner = node.parent
      let anchor = node
      if (ts.isVariableDeclaration(owner) && owner.initializer === node && owner.parent.declarations.length === 1 && ts.isVariableStatement(owner.parent.parent)) {
        anchor = owner.parent.parent
      } else if (ts.isPropertyAssignment(owner) && owner.initializer === node) {
        anchor = owner
      }
      const start = node.getStart(file)
      const {line, character} = file.getLineAndCharacterOfPosition(start)
      // 只接受紧贴函数或声明的独立中文注释，忽略代码内字符串和更早的无关说明。
      const immediateComment = (subject) => {
        const trivia = content.slice(subject.getFullStart(), subject.getStart(file))
        const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.Standard, trivia)
        let lastComment = ''
        let end = 0
        for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
          if (token === ts.SyntaxKind.MultiLineCommentTrivia || token === ts.SyntaxKind.SingleLineCommentTrivia) {
            lastComment = scanner.getTokenText()
            end = scanner.getTextPos()
          }
        }
        return /[\u3400-\u9fff]/.test(lastComment) && /^[ \t]*(?:\r?\n[ \t]*)?$/.test(trivia.slice(end))
      }
      const named = node.name?.getText(file) ?? ((ts.isVariableDeclaration(owner) || ts.isPropertyAssignment(owner)) ? owner.name.getText(file) : '')
      details.push({file:entry,line:line+1,column:character+1,name:named,documented:immediateComment(node)||immediateComment(anchor)})
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
}
areas.forEach(inspect)
const grouped = {}
for (const f of details) {
  const area = f.file.split('/')[0]
  const row = grouped[area] ??= {total:0, documented:0}
  row.total++
  if (f.documented) row.documented++
}
process.stdout.write(JSON.stringify(process.argv.includes('--summary') ? grouped : {grouped, details}, null, 2)+'\n')
