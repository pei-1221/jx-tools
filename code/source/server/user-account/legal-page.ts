/** 将运营者维护的文本按段落、标题和表格排版。正文始终作为已转义文本输出。 */
export function legalPage(source: string, title: string, localWindows = false) {
  const escape = (text: string) => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const blocks = source.trim().split(/\r?\n\s*\r?\n/).map(block => {
    const lines = block.split(/\r?\n/)
    if (lines.length === 1 && block.startsWith('# ')) return '<h1>' + escape(block.slice(2)) + '</h1>'
    if (lines.length === 1 && block.startsWith('## ')) return '<h2>' + escape(block.slice(3)) + '</h2>'
    if (lines.every(line => line.startsWith('|') && line.endsWith('|')) && /^\|[\s:|-]+\|$/.test(lines[1] ?? '')) {
      const rows = lines.filter((_,index) => index !== 1).map((line,index) => {
        const tag = index === 0 ? 'th' : 'td'
        return '<tr>' + line.slice(1,-1).split('|').map(cell => '<' + tag + '>' + escape(cell.trim()) + '</' + tag + '>').join('') + '</tr>'
      })
      return '<div class="table"><table>' + rows.join('') + '</table></div>'
    }
    if (lines.every(line => line.startsWith('- '))) return '<ul>' + lines.map(line => '<li>' + escape(line.slice(2)) + '</li>').join('') + '</ul>'
    return '<p>' + escape(block) + '</p>'
  })
  return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + escape(title) + ' · JX TOOLS</title><style>body{max-width:56rem;margin:40px auto;padding:0 20px;color:#203149;font:16px/1.8 system-ui,sans-serif;overflow-wrap:anywhere}h1{font-size:26px}h2{font-size:19px;margin-top:2em}.table{overflow-x:auto}table{border-collapse:collapse}td,th{border:1px solid ' + (localWindows ? '#dae2ec' : '#dce1e7') + ';padding:8px;text-align:left;vertical-align:top}th{background:#eef3f9}p{white-space:pre-line}</style><main>' + blocks.join('\n') + '</main></html>'
}
