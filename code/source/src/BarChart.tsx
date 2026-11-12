import { useEffect, useRef, useState } from 'react'
import type { Cell } from './domain/spreadsheet'

export function BarChart({ groups, busy, onDownload }: {
  groups: Cell[][]
  busy: boolean
  onDownload: (png: Blob) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const element = canvas.current
    const container = element?.parentElement
    if (!element || !container) return
    const context = element.getContext('2d')
    if (!context) return

    function draw() {
      if (!element || !container || !context) return
      const points = groups.map(([label, value]) => ({
        value: Number(value),
        lines: String(label).match(/.{1,7}/gsu) ?? [],
      }))
      const width = Math.max(480, container.clientWidth - 2, 40 + 112 * points.length)
      const spacing = (width - 40) / points.length
      const height = 300 + 20 * Math.max(...points.map(point => point.lines.length))
      const density = Math.max(2, window.devicePixelRatio || 1)
      element.width = Math.ceil(width * density)
      element.height = Math.ceil(height * density)
      element.style.width = `${width}px`
      element.style.height = `${height}px`
      context.setTransform(density, 0, 0, density, 0, 0)
      context.fillStyle = '#fff'
      context.fillRect(0, 0, width, height)
      context.fillStyle = '#172a25'
      context.font = 'bold 20px system-ui, sans-serif'
      context.fillText('分类金额合计', 20, 32)

      const magnitude = Math.max(...points.map(point => Math.abs(point.value))) || 1
      const low = Math.min(0, ...points.map(point => point.value / magnitude))
      const high = Math.max(0, ...points.map(point => point.value / magnitude))
      const y = (ratio: number) => 68 + (high - ratio) * 176 / (high - low || 1)
      const baseline = high === low ? 244 : y(0)
      context.fillStyle = '#64766e'
      context.fillRect(20, baseline, width - 40, 1)
      context.font = '14px system-ui, sans-serif'
      context.textAlign = 'center'

      points.forEach(({ value, lines }, index) => {
        const center = 20 + spacing * (index + 0.5)
        const end = high === low ? baseline : y(value / magnitude)
        context.fillStyle = '#26785f'
        context.fillRect(center - 23, Math.min(end, baseline), 46, Math.abs(end - baseline))
        context.fillStyle = '#172a25'
        context.fillText(String(value), center, end + (value < 0 ? 17 : -8), spacing - 12)
        lines.forEach((line, lineIndex) => context.fillText(line, center, 280 + lineIndex * 20, spacing - 12))
      })
    }

    const observer = new ResizeObserver(draw)
    observer.observe(container)
    window.addEventListener('resize', draw)
    draw()
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', draw)
    }
  }, [groups])

  function download() {
    setError('')
    const element = canvas.current
    if (!element?.getContext('2d')) {
      setError('当前浏览器无法绘制柱状图。')
      return
    }
    element.toBlob(blob => {
      if (blob) onDownload(blob)
      else setError('PNG 生成失败，请重试。')
    }, 'image/png')
  }

  return (
    <section aria-label="柱状图">
      <h3>柱状图</h3>
      <div className="table-scroll">
        <canvas ref={canvas} role="img" aria-label={groups.map(([label, value]) => `${label}：${value}`).join('，')} />
      </div>
      {error && <p role="alert">{error}</p>}
      <p><button type="button" disabled={busy} onClick={download}>导出柱状图为 PNG</button></p>
    </section>
  )
}
