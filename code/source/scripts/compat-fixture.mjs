import fs from 'node:fs/promises'
import { exportTables } from '../src/domain/spreadsheet.ts'
const rows = [['名称', '数值', '文本'], ['中文姓名', -12, '=1+1'], ['正常', 123.45, '＠SUM(A1)'], ['转义引号', 0, 'a,"b']]
await fs.writeFile(new URL('../../../evidence/compat-v41.xlsx', import.meta.url), exportTables([{ name: '安全导出', rows }]))
