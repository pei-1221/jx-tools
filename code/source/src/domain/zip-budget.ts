import { Inflate } from 'fflate'
import { limits } from './resource-limits.ts'

/** Validate both central metadata and actual streamed output before SheetJS sees a ZIP. */
/** 在交给工作簿解析器前，交叉核对 ZIP 目录、分段边界及实际解压总量，超预算立即拒绝。 */
export function checkZipBudget(bytes: Uint8Array, budget = limits.inflatedBytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  /** 按 ZIP 的小端格式读取两字节目录字段。 */
  const u16 = (p: number) => view.getUint16(p, true)
  /** 按 ZIP 的小端格式读取四字节长度和偏移量。 */
  const u32 = (p: number) => view.getUint32(p, true)
  /** 以统一的错误结束读取，避免把部分不可信内容当作工作表。 */
  const fail = () => { throw new Error('XLSX 压缩目录无效或使用了不支持的压缩格式。') }
  /** 检查扩展目录字段边界并拒绝不支持的 ZIP64 元数据。 */
  const checkExtra = (offset: number, length: number) => {
    const end = offset + length
    while (offset < end) {
      if (offset + 4 > end) fail()
      const id = u16(offset), size = u16(offset + 2)
      // SheetJS honors ZIP64 sizes even when 32-bit fields are non-sentinel.
      if (id === 1 || offset + 4 + size > end) fail()
      offset += 4 + size
    }
  }
  if (bytes.length < 22) fail()
  let end = bytes.length - 22
  while (end >= Math.max(0, bytes.length - 65557) && u32(end) !== 0x06054b50) end--
  if (end < 0 || end < bytes.length - 65557 || end + 22 + u16(end + 20) !== bytes.length) fail()
  if (u16(end + 4) || u16(end + 6) || u16(end + 8) !== u16(end + 10)) fail()
  const count = u16(end + 10), start = u32(end + 16), size = u32(end + 12)
  if (!count || count > 4096 || start + size !== end) fail()
  let cursor = start, declared = 0, actual = 0, worksheetCount = 0
  const names = new Set<string>(), ranges: [number, number][] = []
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > end || u32(cursor) !== 0x02014b50) fail()
    const method = u16(cursor + 10), flags = u16(cursor + 8)
    const compressed = u32(cursor + 20), expanded = u32(cursor + 24)
    const nameLength = u16(cursor + 28), extra = u16(cursor + 30), comment = u16(cursor + 32)
    const local = u32(cursor + 42)
    if (cursor + 46 + nameLength + extra + comment > end || flags & ~(0x800 | 8 | 6) || ![0, 8].includes(method)) fail()
    checkExtra(cursor + 46 + nameLength, extra)
    const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(cursor + 46, cursor + 46 + nameLength))
    if (!name || names.has(name) || name.includes('\\') || name.split('/').includes('..') || name.startsWith('/')) fail()
    names.add(name)
    if (/^xl\/worksheets\/[^/]+\.xml$/i.test(name) && ++worksheetCount > limits.sheets)
      throw new Error('工作表数量超过 13 张上限。')
    declared += expanded
    if (declared > budget) throw new Error('XLSX 解压内容超过 200 MiB 上限。')
    if (local + 30 > start || u32(local) !== 0x04034b50 || u16(local + 8) !== method || u16(local + 6) !== flags) fail()
    const localNameLength = u16(local + 26), dataStart = local + 30 + localNameLength + u16(local + 28)
    if (dataStart + compressed > start || localNameLength !== nameLength ||
        new TextDecoder().decode(bytes.subarray(local + 30, local + 30 + localNameLength)) !== name) fail()
    checkExtra(local + 30 + localNameLength, u16(local + 28))
    if (!(flags & 8) && (u32(local + 18) !== compressed || u32(local + 22) !== expanded)) fail()
    if ((flags & 8) && ((u32(local + 18) !== 0 && u32(local + 18) !== compressed) ||
        (u32(local + 22) !== 0 && u32(local + 22) !== expanded))) fail()
    ranges.push([local, dataStart + compressed])
    let entryBytes = 0
    /** 对实际输出逐块累计大小，防止压缩目录虚报解压长度。 */
    const accept = (chunk: Uint8Array) => {
      entryBytes += chunk.length
      actual += chunk.length
      if (actual > budget || entryBytes > expanded)
        throw new Error('XLSX 实际解压内容超限或与声明不符。')
    }
    if (method === 0) accept(bytes.subarray(dataStart, dataStart + compressed))
    else {
      const inflater = new Inflate(accept)
      for (let p = dataStart; p < dataStart + compressed; p += 1024)
        inflater.push(bytes.subarray(p, Math.min(p + 1024, dataStart + compressed)), p + 1024 >= dataStart + compressed)
    }
    if (entryBytes !== expanded) fail()
    cursor += 46 + nameLength + extra + comment
  }
  if (cursor !== end) fail()
  ranges.sort(/* 按文件片段的物理起点排序，便于检查重叠字节。 */ (a, b) => a[0] - b[0])
  if (ranges.some(/* 发现多个条目占用同一片段时拒绝整份压缩包。 */ (range, i) => i > 0 && range[0] < ranges[i - 1][1])) fail()
}
