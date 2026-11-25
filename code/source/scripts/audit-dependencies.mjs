import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import process from 'node:process'
import { verifyGlobMitigation } from './harden-glob.mjs'

const locations = verifyGlobMitigation()
const npm = process.env.npm_execpath
if (!npm) throw Error('Run through npm run security:audit')
const result = spawnSync(process.execPath, [npm, 'audit', '--json', '--audit-level=low'], { encoding: 'utf8', timeout: 120000, maxBuffer: 8 * 1024 * 1024 })
if (result.error || ![0, 1].includes(result.status)) throw Error('npm audit could not complete')
const report = JSON.parse(result.stdout)
if (report.error || !report.vulnerabilities || !report.metadata) throw Error('Invalid npm audit report')
fs.mkdirSync('test-results', { recursive: true })
fs.writeFileSync('test-results/npm-audit.json', JSON.stringify(report, null, 2))
const known = 'https://github.com/advisories/GHSA-fc5q-39xc-vjpf'
const unresolved = []
for (const [name, item] of Object.entries(report.vulnerabilities)) {
  for (const via of item.via) {
    if (typeof via === 'string') {
      if (!report.vulnerabilities[via]) unresolved.push(`${name}: unrecognized dependency ${via}`)
    } else if (name !== 'picomatch' || via.url !== known || via.name !== 'picomatch' || !item.nodes.every(/* 只允许审计报告中已逐一确认执行过隔离措施的安装路径。 */ node => locations.includes(node))) {
      unresolved.push(`${name}: ${via.url}`)
    }
  }
}
if (unresolved.length) throw Error('Unmitigated advisories:\n' + unresolved.join('\n'))
process.stdout.write(`Raw npm audit findings: ${report.metadata.vulnerabilities.total}.\n`)
if (report.metadata.vulnerabilities.total) process.stdout.write('GHSA-fc5q-39xc-vjpf remains upstream-unpatched. Verified local mitigation rejects repeated extglobs before compilation; full raw audit retained in test-results/npm-audit.json.\n')
