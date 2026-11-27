import type { Grid } from './table-query'
import type { Cell } from '../domain/spreadsheet'

type DisplayText = (row: number, column: number, cell: Cell) => string
type GridView = Pick<Grid, 'headers' | 'rows' | 'sourceColumns'>
type Binding = { grid: GridView; text: DisplayText; keys: string[]; cells: HTMLTableCellElement[] }
const bindings = new WeakMap<HTMLTableElement, Binding>()
// 同一输入在应用清洗步骤后可能重建表格。宽度只留在当前输入的内存中。
const inputWidths = new WeakMap<object, Map<string, number>>()
const minimumWidth = 56

/** 按当前字体和单元格内边距测量整列，包括其他分页中的显示值。 */
function contentWidth(table: HTMLTableElement, binding: Binding, column: number) {
  const head = binding.cells[column]
  const canvas = document.createElement('canvas').getContext('2d')
  if (!canvas) return head.offsetWidth
  const body = table.tBodies[0]?.rows[0]?.cells[column]
  const style = getComputedStyle(body ?? head)
  const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)
  canvas.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily
  let widest = 0
  for (let row = 1; row < binding.grid.rows.length; row++) {
    const value = binding.text(row, column, binding.grid.rows[row][column] ?? null)
    for (const line of value.split(/\r?\n/)) widest = Math.max(widest, canvas.measureText(line).width)
  }
  // 编辑按钮、合计行及表头箭头的占用也计入适应宽度。
  for (const cell of [body, table.tFoot?.rows[0]?.cells[column]]) {
    if (cell) widest = Math.max(widest, canvas.measureText(cell.innerText).width)
  }
  const button = head.querySelector('button')
  const title = getComputedStyle(button ?? head)
  canvas.font = title.fontWeight + ' ' + title.fontSize + ' ' + title.fontFamily
  const label = button?.innerText || binding.grid.headers[column]
  const header = canvas.measureText(label).width + parseFloat(title.paddingLeft) +
    parseFloat(title.paddingRight) + (button ? 16 + (parseFloat(title.columnGap) || 0) : 0)
  return Math.max(minimumWidth, Math.ceil(Math.max(header, widest + padding) + 8))
}

/** 用首行的实际像素宽度固定布局，拖动一列时相邻列保持原宽。 */
function setWidths(table: HTMLTableElement, cells: HTMLTableCellElement[], widths: number[]) {
  table.classList.add('jq-fixed-columns')
  table.style.width = widths.reduce((sum, px) => sum + px, 0) + 'px'
  cells.forEach((cell, index) => { cell.style.width = widths[index] + 'px' })
}

/** 在表头末端挂载独立的调宽热区，原有列菜单继续接收其余区域的点击。 */
function addGrip(table: HTMLTableElement, binding: Binding, index: number, saved: Map<string, number>) {
  const cell = binding.cells[index]
  const grip = document.createElement('span')
  grip.className = 'jq-width-grip'
  grip.tabIndex = 0
  grip.title = '拖动调整列宽，双击适应内容'
  grip.setAttribute('role', 'separator')
  grip.setAttribute('aria-orientation', 'vertical')
  grip.setAttribute('aria-valuemin', String(minimumWidth))
  grip.setAttribute('aria-label', '调整' + binding.grid.headers[index] + '列宽')
  cell.append(grip)
  const measure = () => binding.cells.map(th => th.getBoundingClientRect().width)
  let drag: {id: number; x: number; widths: number[]; fixed: boolean} | undefined

  /** 每次仅替换目标列的宽度，放开指针后才记录这次修改。 */
  function resize(before: number[], px: number, remember: boolean) {
    const widths = before.slice()
    widths[index] = Math.max(minimumWidth, Math.round(px))
    setWidths(table, binding.cells, widths)
    grip.setAttribute('aria-valuenow', String(widths[index]))
    if (remember) binding.keys.forEach((key, i) => saved.set(key, widths[i]))
  }
  /** 没有完成的拖动回到手势开始时的布局。 */
  function cancel() {
    if (!drag) return
    if (drag.fixed) setWidths(table, binding.cells, drag.widths)
    else restoreAuto(table, binding.cells)
    grip.setAttribute('aria-valuenow', String(Math.round(drag.widths[index])))
    drag = undefined
  }
  grip.onfocus = () => grip.setAttribute('aria-valuenow', String(Math.round(cell.getBoundingClientRect().width)))
  grip.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return
    event.preventDefault()
    grip.focus({preventScroll:true})
    drag = {id:event.pointerId, x:event.clientX, widths:measure(), fixed:table.classList.contains('jq-fixed-columns')}
    grip.setPointerCapture(event.pointerId)
  }
  grip.onpointermove = event => {
    if (drag?.id === event.pointerId && event.clientX !== drag.x)
      resize(drag.widths, drag.widths[index] + event.clientX - drag.x, false)
  }
  grip.onpointerup = event => {
    if (!drag || drag.id !== event.pointerId) return
    if (drag.x === event.clientX) { cancel(); return }
    resize(drag.widths, drag.widths[index] + event.clientX - drag.x, true)
    drag = undefined
  }
  grip.onpointercancel = cancel
  grip.onlostpointercapture = cancel
  grip.onclick = event => event.stopPropagation()
  grip.ondblclick = event => {
    event.stopPropagation()
    resize(measure(), contentWidth(table, binding, index), true)
  }
  grip.onkeydown = event => {
    if (event.key === 'Escape') { cancel(); return }
    if (!['ArrowLeft','ArrowRight','Enter'].includes(event.key)) return
    event.preventDefault()
    const widths = measure()
    const target = event.key === 'Enter' ? contentWidth(table, binding, index) :
      widths[index] + (event.key === 'ArrowLeft' ? -8 : 8)
    resize(widths, target, true)
  }
}

/** 尚未调宽或当前没有匹配列时使用清洗表原来的自动布局。 */
function restoreAuto(table: HTMLTableElement, cells: HTMLTableCellElement[]) {
  table.classList.remove('jq-fixed-columns')
  table.style.removeProperty('width')
  cells.forEach(cell => cell.style.removeProperty('width'))
}

/** 仅连接清洗结果主表，不处理参数区、其他工具或导出。 */
export function attachCleaningColumnWidths(root: HTMLElement | null, input: object, grid: GridView, text: DisplayText) {
  const table = root?.querySelector<HTMLTableElement>(':scope > .table-scroll > table')
  const row = table?.tHead?.rows[0]
  if (!table || !row || !row.cells.length) return
  const cells = Array.from(row.cells)
  const keys = grid.headers.map((name, i) => {
    const source = grid.sourceColumns?.[i] ?? i
    return source < 0 ? 'field:' + name : 'source:' + source
  })
  const old = bindings.get(table)
  if (old && keys.length === old.keys.length &&
    keys.every((key, i) => key === old.keys[i] && cells[i] === old.cells[i] && cells[i].lastElementChild?.classList.contains('jq-width-grip'))) {
    old.grid = grid
    old.text = text
    return
  }
  const binding = {grid, text, keys, cells}
  bindings.set(table, binding)
  const saved = inputWidths.get(input) ?? new Map<string, number>()
  inputWidths.set(input, saved)
  restoreAuto(table, cells)
  cells.forEach((cell, i) => {
    cell.querySelector('.jq-width-grip')?.remove()
    addGrip(table, binding, i, saved)
  })
  if (keys.some(key => saved.has(key)))
    setWidths(table, cells, keys.map((key, i) => saved.get(key) ?? cells[i].getBoundingClientRect().width))
}
