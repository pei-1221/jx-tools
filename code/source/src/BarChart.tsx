import { useEffect, useRef, useState } from 'react'
import type { Cell } from './domain/spreadsheet'

/** 预览所选数据的柱图并提供图片导出。 */
export function BarChart({ groups, busy, onDownload }: {
  groups: Cell[][]
  busy: boolean
  onDownload: (png: Blob) => void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState('')
  useEffect(/* 在分组数据或容器宽度变化时重绘，并在卸载时解除监听。 */ () => {
    const element = canvas.current
    const container = element?.parentElement
    if (!element || !container) return
    const context = element.getContext('2d')
    if (!context) return

    /** 按容器宽度和屏幕像素密度绘制正负金额、零基线及多行分类名。 */
    function draw() {
      if (!element || !container || !context) return
      const points = groups.map(/* 转换 groups 中的每一项，组装包含值、lines的记录。 */ ([label, value]) => ({
        value: Number(value),
        lines: String(label).match(/.{1,7}/gsu) ?? [],
      }))
      const width = Math.max(480, container.clientWidth - 2, 40 + 112 * points.length)
      const spacing = (width - 40) / points.length
      const height = 300 + 20 * Math.max(...points.map(/* 转换 points 中的每一项，取出长度。 */ point => point.lines.length))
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

      const magnitude = Math.max(...points.map(/* 用最大绝对金额归一化绘图比例，兼容全部为负数的数据。 */ point => Math.abs(point.value))) || 1
      const low = Math.min(0, ...points.map(/* 转换 points 中的每一项，计算 point.value / magnitude。 */ point => point.value / magnitude))
      const high = Math.max(0, ...points.map(/* 转换 points 中的每一项，计算 point.value / magnitude。 */ point => point.value / magnitude))
      /** 将数值映射为绘图区的纵坐标。 */
      const y = (ratio: number) => 68 + (high - ratio) * 176 / (high - low || 1)
      const baseline = high === low ? 244 : y(0)
      context.fillStyle = '#64766e'
      context.fillRect(20, baseline, width - 40, 1)
      context.font = '14px system-ui, sans-serif'
      context.textAlign = 'center'

      points.forEach(/* 以零基线为起点分别绘制正负金额，数值标签贴近柱端。 */ ({ value, lines }, index) => {
        const center = 20 + spacing * (index + 0.5)
        const end = high === low ? baseline : y(value / magnitude)
        context.fillStyle = '#26785f'
        context.fillRect(center - 23, Math.min(end, baseline), 46, Math.abs(end - baseline))
        context.fillStyle = '#172a25'
        context.fillText(String(value), center, end + (value < 0 ? 17 : -8), spacing - 12)
        lines.forEach(/* 长分类名分行居中排列，限制到各柱所占宽度。 */ (line, lineIndex) => context.fillText(line, center, 280 + lineIndex * 20, spacing - 12))
      })
    }

    const observer = new ResizeObserver(draw)
    observer.observe(container)
    window.addEventListener('resize', draw)
    draw()
    return /* 断开尺寸观察并移除窗口回调，避免旧画布继续重绘。 */ () => {
      observer.disconnect()
      window.removeEventListener('resize', draw)
    }
  }, [groups])

  /** 将当前图表保存为图片。 */
  function download() {
    setError('')
    const element = canvas.current
    if (!element?.getContext('2d')) {
      setError('当前浏览器无法绘制柱状图。')
      return
    }
    element.toBlob(/* 图像编码完成后，通知调用方执行 onDownload，更新错误信息为“PNG 生成失败，请重试。”。 */ blob => {
      if (blob) onDownload(blob)
      else setError('PNG 生成失败，请重试。')
    }, 'image/png')
  }

  return (
    <section aria-label="柱状图">
      <h3>柱状图</h3>
      <div className="table-scroll">
        <canvas ref={canvas} role="img" aria-label={groups.map(/* 转换 groups 中的每一项，计算 `${label}：${value}`。 */ ([label, value]) => `${label}：${value}`).join('，')} />
      </div>
      {error && <p role="alert">{error}</p>}
      <p><button type="button" disabled={busy} onClick={download}>导出柱状图为 PNG</button></p>
    </section>
  )
}
