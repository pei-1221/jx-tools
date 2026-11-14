import { mkdir, readFile, writeFile, access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { passwordHash, token } from './auth.ts'
import { SupportStore } from './store.ts'
import { validateFeedback } from '../src/admin/contracts.ts'

const folder = fileURLToPath(new URL('../user-data/', import.meta.url))
await mkdir(folder, { recursive: true })
const configPath = join(folder, 'admin-config.json')
let exists = false
try {
  await access(configPath)
  exists = true
} catch {
  /* First setup. */
}
if (exists)
  throw Error(
    '管理员已初始化，不覆盖账号和数据。配置位于 user-data/admin-config.json。',
  )
const password = token(),
  user = 'admin'
const config = {
  adminUser: user,
  passwordHash: await passwordHash(password),
  origin: 'http://127.0.0.1:4399',
  host: '127.0.0.1',
  port: 4399,
}
await writeFile(configPath, JSON.stringify(config, null, 2), {
  flag: 'wx',
  mode: 0o600,
})
await writeFile(
  join(folder, '管理员登录信息.txt'),
  `JX TOOLS 本机验收账号\n地址：http://127.0.0.1:4399/#/admin\n账号：${user}\n密码：${password}\n\n此文件仅存本机，不要上传到仓库或公开网站。验收后可删除此明文记录，保留安全存放的密码。\n运行 npm run admin:start 启动。本机示例不等于线上部署。\n`,
  { flag: 'wx', mode: 0o600 },
)
if (process.argv.includes('--demo')) {
  const store = new SupportStore(join(folder, 'support.sqlite'))
  try {
    const titles = [
      '休息日出勤的工时如何核对',
      '希望批量核对时保留当前筛选',
      '导入后不知道怎样选择月份',
      '导出报表的名称希望更清楚',
      '第一次使用找不到工作日设置',
    ]
    for (let i = 0; i < titles.length; i++) {
      const receipt = store.submit(
        validateFeedback({
          requestId: randomUUID(),
          receiptKey: token(),
          module: 'attendance',
          category: [
            'calculation',
            'suggestion',
            'difficulty',
            'suggestion',
            'difficulty',
          ][i],
          title: titles[i],
          description: '本条为本地验收用合成反馈，不是真实用户数据。',
          steps: '导入合成报表，打开考勤核对页面。',
          expected: '可以清楚理解操作和统计口径。',
          actual: '希望获得进一步说明。',
          contact: '',
          version: 'V41 演示',
          environment: '合成测试环境',
          consent: true,
          ...(i === 0
            ? {
                report: {
                  name: '合成考勤报表',
                  sheets: [
                    {
                      name: '工时表',
                      rows: [
                        ['工号', '姓名', '应出勤(h)', '认可工时(h)', '说明'],
                        ['DEMO-001', '示例员工', 168, 176, '休息日出勤增加8h'],
                      ],
                    },
                    {
                      name: '逐日明细',
                      rows: [
                        ['日期', '上班', '下班', '工时(h)'],
                        ['2026-11-29', '09:00', '18:00', 8],
                      ],
                    },
                  ],
                },
              }
            : {}),
        }),
        true,
      )
      if (i > 0)
        store.update(
          receipt.id,
          {
            revision: 0,
            status: i === 1 ? 'progress' : i === 3 ? 'resolved' : 'triage',
            priority: i === 2 ? 'high' : 'normal',
            owner: '管理员',
            tags: '本地演示',
            reply: i === 3 ? '已提供报表名称填写说明。' : '',
            note: '用于人工验收流程。',
          },
          '本地初始化',
        )
    }
  } finally {
    store.close()
  }
}
await readFile(configPath) // Verify the newly written configuration is readable.
process.stdout.write(
  '初始化完成。账号保存在 user-data/管理员登录信息.txt，未打印密码。\n',
)
