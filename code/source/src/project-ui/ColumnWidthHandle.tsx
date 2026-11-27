import { useRef, useState } from 'react'
import type { Cell } from '../domain/spreadsheet'
import { limitWidth, maxColumnWidth, minColumnWidth } from './table-column-widths'

type Props = {
  index: number
  label: string
  rows: Cell[][]
  width?: number
  text?: (row: number, column: number) => string
  preview: (widths?: number[]) => void
  save: (widths: number[]) => void
}

/** 读取布局引擎已排好的各列，第一次拖动时锁住相邻列。 */
function measureHeaders(grip: HTMLElement) {
  const row = grip.closest('tr')!
  return Array.from(row.cells, cell => cell.getBoundingClientRect().width)
}

/** 按当前字体测量整列数据，计入单元格留白及表头菜单按钮。 */
function fitColumn(grip: HTMLElement, props: Props) {
  const head = grip.closest('th')!
  const table = head.closest('table')!
  const context = document.createElement('canvas').getContext('2d')
  if (!context) return head.offsetWidth
  const body = getComputedStyle(table.tBodies[0]?.rows[0]?.cells[props.index] ?? head)
  context.font = body.fontWeight + ' ' + body.fontSize + ' ' + body.fontFamily
  const padding = parseFloat(body.paddingLeft) + parseFloat(body.paddingRight)
  let widest = 0
  for (let r = 1; r < props.rows.length && widest + padding < maxColumnWidth; r++) {
    const value = props.text?.(r, props.index) ?? String(props.rows[r][props.index] ?? '')
    for (const line of value.split('\n')) widest = Math.max(widest, context.measureText(line).width)
  }
  const button = head.querySelector('button')
  const title = getComputedStyle(button ?? head)
  context.font = title.fontWeight + ' ' + title.fontSize + ' ' + title.fontFamily
  const header = context.measureText(props.label).width + parseFloat(title.paddingLeft) +
    parseFloat(title.paddingRight) + (button ? 16 + (parseFloat(title.columnGap) || 0) : 0)
  return limitWidth(Math.ceil(Math.max(header, widest + padding) + 8))
}

/** 仅在释放指针或键盘调宽时保存。取消操作后恢复之前的自动或手动布局。 */
export function ColumnWidthHandle(props: Props) {
  const drag = useRef<{ id: number; x: number; widths: number[] } | undefined>(undefined)
  const [dragWidth, setDragWidth] = useState<number>()
  const [focusWidth, setFocusWidth] = useState<number>()
  /** 用同一组实测宽度只替换当前列。 */
  function resize(widths: number[], value: number) {
    const next = widths.slice()
    next[props.index] = limitWidth(value)
    return next
  }
  /** 取消未完成的拖动并恢复整表布局。 */
  function cancel() {
    if (!drag.current) return
    drag.current = undefined
    props.preview()
    setDragWidth(undefined)
  }
  return <span role="separator" tabIndex={0} aria-orientation="vertical"
    aria-label={'调整' + props.label + '列宽'} aria-valuemin={minColumnWidth} aria-valuemax={maxColumnWidth}
    aria-valuenow={dragWidth ?? props.width ?? focusWidth}
    onFocus={event => setFocusWidth(Math.round(event.currentTarget.closest('th')!.getBoundingClientRect().width))} className="jx-column-grip"
    title="拖动调整列宽，双击适应内容" data-width={dragWidth}
    onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const widths = measureHeaders(event.currentTarget)
      drag.current = { id: event.pointerId, x: event.clientX, widths }
      event.currentTarget.focus({ preventScroll: true })
      event.currentTarget.setPointerCapture(event.pointerId)
    }}
    onPointerMove={event => {
      const start = drag.current
      if (!start || event.pointerId !== start.id || event.clientX === start.x && dragWidth === undefined) return
      const next = resize(start.widths, start.widths[props.index] + event.clientX - start.x)
      props.preview(next)
      setDragWidth(next[props.index])
    }}
    onPointerUp={event => {
      const start = drag.current
      if (!start || start.id !== event.pointerId) return
      drag.current = undefined
      props.preview()
      setDragWidth(undefined)
      if (event.clientX !== start.x)
        props.save(resize(start.widths, start.widths[props.index] + event.clientX - start.x))
    }}
    onPointerCancel={cancel} onLostPointerCapture={cancel}
    onClick={event => event.stopPropagation()}
    onDoubleClick={event => {
      event.stopPropagation()
      props.save(resize(measureHeaders(event.currentTarget), fitColumn(event.currentTarget, props)))
    }}
    onKeyDown={event => {
      if (event.key === 'Escape') { cancel(); return }
      if (!['ArrowLeft', 'ArrowRight', 'Enter', 'Home'].includes(event.key)) return
      event.preventDefault()
      event.stopPropagation()
      const widths = measureHeaders(event.currentTarget)
      const step = event.shiftKey ? 32 : 8
      const value = event.key === 'ArrowLeft' ? widths[props.index] - step :
        event.key === 'ArrowRight' ? widths[props.index] + step : fitColumn(event.currentTarget, props)
      props.save(resize(widths, value))
    }} />
}
