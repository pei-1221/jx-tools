import assert from 'node:assert/strict'

const guideText = '每位员工分上午、下午两行。点击状态查看对应时段打卡依据；左右滚动查看整月。筛选仅影响查看，导出包含本月全部员工。'

function attendanceCsv(missingPunch) {
  const rows = ['工号,部门,日期,打卡时间,员工姓名']
  for (let day = 1; day <= 30; day++) {
    const date = '2026-11-' + String(day).padStart(2, '0')
    if ([0, 6].includes(new Date(date + 'T12:00:00Z').getUTCDay())) continue
    for (const time of ['09:00', '12:00', '14:00', '18:00']) {
      if (missingPunch && day === 2 && time === '18:00') continue
      rows.push(['A01', '办公室', date, time, '员工甲'].join(','))
    }
  }
  return Buffer.from('\uFEFF' + rows.join('\r\n'))
}

export async function checkPendingGuide(browser, url, expectedDays) {
  const context = await browser.newContext({locale: 'zh-CN', timezoneId: 'Asia/Shanghai', viewport: {width: 1912, height: 948}})
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const button = name => page.getByRole('button', {name, exact: true})
    await page.goto(url)
    await page.addLocatorHandler(button('跳过指引'), () => button('跳过指引').click())
    await page.getByLabel('选择导入文件').setInputFiles({
      name: '考勤.csv', mimeType: 'text/csv', buffer: attendanceCsv(expectedDays === 1)
    })
    await page.getByLabel('考勤年月').fill('2026-11')
    await button('下一步：确认规则').click()
    await button('四次打卡').click()
    await page.getByRole('button', {name: /确认规则.*核对/}).last().click()

    const guide = page.locator('.review-table-guide').filter({hasText: '筛选仅影响查看'})
    await guide.waitFor()
    const summary = await page.locator('main').innerText()
    const days = summary.match(/待核对\s*(\d+)\s*人日/)
    assert.equal(days?.[1], String(expectedDays), '待核对人日数')
    const visibleText = (await guide.innerText()).replace(/\s+/g, '')
    assert.equal(visibleText, guideText + (expectedDays === 1 ? '需核对' : ''), '月度考勤明细说明文字')
    return '待核对 ' + expectedDays + ' 人日，说明末尾' + (expectedDays ? '显示' : '隐藏') + '「需核对」'
  } finally {
    await context.close()
  }
}
