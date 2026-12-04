import { Buffer } from 'node:buffer'
import { inflateSync } from 'node:zlib'
import { HELP_LIMITS } from '../model.ts'
/** 为 PNG 类型和数据字节计算 CRC-32 校验值。 */
function crc(bytes: Uint8Array) {
  let value = 0xffffffff
  for (const byte of bytes) { value ^= byte; for (let n = 0; n < 8; n++) value = (value >>> 1) ^ (0xedb88320 & -(value & 1)) }
  return (value ^ 0xffffffff) >>> 0
}
/** Accept browser-canonicalized 8-bit RGB/RGBA PNG only; strip ancillary chunks. */
/** 校验 PNG 尺寸、分块校验和与解压上限，仅保留渲染必需的数据块。 */
export function validatePng(base64: unknown): Buffer {
  if (typeof base64 !== 'string' || base64.length > Math.ceil(HELP_LIMITS.imageBytes / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw Error('图片必须是 1 MiB 以内的 PNG')
  const bytes = Buffer.from(base64, 'base64')
  if (bytes.length > HELP_LIMITS.imageBytes || !bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw Error('图片格式无效')
  const kept = [bytes.subarray(0, 8)], compressed: Buffer[] = []
  let offset = 8, width = 0, height = 0, channels = 0, ended = false, dataEnded = false
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw Error('图片损坏')
    const length = bytes.readUInt32BE(offset), end = offset + 12 + length
    if (end > bytes.length) throw Error('图片损坏')
    const type = bytes.toString('ascii', offset + 4, offset + 8), data = bytes.subarray(offset + 8, end - 4)
    if (crc(bytes.subarray(offset + 4, end - 4)) !== bytes.readUInt32BE(end - 4)) throw Error('图片校验失败')
    if (offset === 8 && type !== 'IHDR') throw Error('图片缺少尺寸')
    if (type === 'IHDR') {
      if (offset !== 8 || length !== 13) throw Error('图片头损坏')
      width = data.readUInt32BE(0); height = data.readUInt32BE(4); channels = data[9] === 6 ? 4 : data[9] === 2 ? 3 : 0
      if (!width || !height || width * height > HELP_LIMITS.imagePixels || !channels || data[8] !== 8 || data[10] || data[11] || data[12]) throw Error('图片尺寸或编码不支持')
    } else if (type === 'IDAT') {
      if (dataEnded) throw Error('图片数据顺序错误')
      compressed.push(data)
    } else if (type === 'IEND') {
      if (length || !compressed.length || end !== bytes.length) throw Error('图片结尾损坏')
      ended = true
    } else {
      if (compressed.length) dataEnded = true
      if (type[0] === type[0].toUpperCase()) throw Error('图片包含不支持的数据块')
    }
    if (['IHDR', 'IDAT', 'IEND'].includes(type)) kept.push(bytes.subarray(offset, end))
    offset = end
  }
  if (!ended) throw Error('图片不完整')
  const expected = height * (1 + width * channels)
  const inflated = inflateSync(Buffer.concat(compressed), { maxOutputLength: expected })
  if (inflated.length !== expected) throw Error('图片像素数据不完整')
  for (let y = 0; y < height; y++) if (inflated[y * (1 + width * channels)] > 4) throw Error('图片像素数据无效')
  return Buffer.concat(kept)
}
