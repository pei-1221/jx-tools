import fs from 'node:fs/promises'
import process from 'node:process'
import os from 'node:os'
import assert from 'node:assert/strict'
import { performance } from 'node:perf_hooks'
import { createProject } from '../src/domain/project.ts'
import { exportTables } from '../src/domain/spreadsheet.ts'
const evidence = new URL('../../../evidence/', import.meta.url)
await fs.mkdir(evidence, { recursive: true })
const results = []
function measure(name, bytes, fileName, expectedRows, expectedColumns, expectedSheets = 1) {
  globalThis.gc?.()
  const before = process.memoryUsage(), start = performance.now()
  const project = createProject(bytes, fileName, 'statistics')
  assert.equal(project.versions.length, expectedSheets)
  assert.equal(project.versions[0].rows.length, expectedRows)
  assert.equal(project.versions[0].rows[0].length, expectedColumns)
  const after = process.memoryUsage()
  results.push({ name, ms: Math.round(performance.now() - start), inputBytes: bytes.length, heapDelta: after.heapUsed - before.heapUsed, rss: after.rss })
}
const encoder = new TextEncoder()
measure('100000 data rows, 2 columns', encoder.encode('名称,金额\n' + Array.from({ length: 100000 }, (_, i) => `用户${i},1`).join('\n')), 'narrow.csv', 100001, 2)
measure('256 columns', encoder.encode(Array.from({ length: 256 }, (_, i) => '字段' + i).join(',') + '\n' + Array(256).fill('值').join(',')), 'wide.csv', 2, 256)
measure('13 worksheets', exportTables(Array.from({ length: 13 }, (_, i) => ({ name: 'sheet' + i, rows: [['head'], ['x']] }))), 'sheets.xlsx', 2, 1, 13)
measure('2000000 cells', encoder.encode(Array(20).fill('列').join(',') + '\n' + Array(99999).fill(Array(20).fill('1').join(',')).join('\n')), 'limit.csv', 100000, 20)
assert.throws(() => createProject(encoder.encode(Array(20).fill('列').join(',') + '\n' + Array(100000).fill(Array(20).fill('1').join(',')).join('\n')), 'over.csv', 'statistics'), /上限/)
const report = { node: process.version, cpu: os.cpus()[0].model, ram: os.totalmem(), platform: os.platform(), results, overLimitRejected: true }
await fs.writeFile(new URL('capacity.json', evidence), JSON.stringify(report, null, 2))
process.stdout.write(JSON.stringify(report, null, 2))
