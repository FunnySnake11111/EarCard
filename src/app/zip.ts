/**
 * 零依赖标准 PKZIP 打包/解包器。
 * 写入采用 Store (Method 0) + UTF-8 标志位，并按 Blob 分片拼接避免大数组内存峰值；
 * 读取同时支持 Method 0 (Store) 与 Method 8 (Deflate，via DecompressionStream)。
 */

export type ZipEntryInput = { name: string } & ({ data: Uint8Array } | { blob: Blob; crc: number })

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8')

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function dosDateTime(date = new Date()): { time: number; dosDate: number } {
  const year = Math.max(1980, date.getFullYear())
  const time =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2)) & 0x1f)
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f)
  return { time, dosDate }
}

function toArrayBufferPart(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

export function createZipBlob(entries: ZipEntryInput[], mtime = new Date()): Blob {
  const parts: BlobPart[] = []
  const centralParts: Uint8Array[] = []
  let offset = 0
  const { time, dosDate } = dosDateTime(mtime)

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name)
    const crc = 'blob' in entry ? entry.crc : crc32(entry.data)
    const size = 'blob' in entry ? entry.blob.size : entry.data.byteLength
    if (size + offset + 30 + nameBytes.length > 0xffffffff || entries.length > 65535)
      throw new Error('备份超过 ZIP 格式容量限制')

    // Local File Header (30 bytes + filename)
    const lfh = new Uint8Array(30 + nameBytes.byteLength)
    const lv = new DataView(lfh.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true) // version needed
    lv.setUint16(6, 0x0800, true) // UTF-8 flag
    lv.setUint16(8, 0, true) // compression: Store
    lv.setUint16(10, time, true)
    lv.setUint16(12, dosDate, true)
    lv.setUint32(14, crc, true)
    lv.setUint32(18, size, true)
    lv.setUint32(22, size, true)
    lv.setUint16(26, nameBytes.byteLength, true)
    lv.setUint16(28, 0, true)
    lfh.set(nameBytes, 30)

    parts.push(lfh.buffer)
    parts.push('blob' in entry ? entry.blob : toArrayBufferPart(entry.data))

    // Central Directory Header (46 bytes + filename)
    const cdh = new Uint8Array(46 + nameBytes.byteLength)
    const cv = new DataView(cdh.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true) // version made by
    cv.setUint16(6, 20, true) // version needed
    cv.setUint16(8, 0x0800, true) // UTF-8 flag
    cv.setUint16(10, 0, true) // compression: Store
    cv.setUint16(12, time, true)
    cv.setUint16(14, dosDate, true)
    cv.setUint32(16, crc, true)
    cv.setUint32(20, size, true)
    cv.setUint32(24, size, true)
    cv.setUint16(28, nameBytes.byteLength, true)
    cv.setUint16(30, 0, true) // extra length
    cv.setUint16(32, 0, true) // comment length
    cv.setUint16(34, 0, true) // disk number
    cv.setUint16(36, 0, true) // internal attrs
    cv.setUint32(38, 0, true) // external attrs
    cv.setUint32(42, offset, true) // relative offset of LFH
    cdh.set(nameBytes, 46)
    centralParts.push(cdh)

    offset += lfh.byteLength + size
  }

  let cdSize = 0
  for (const cdh of centralParts) {
    parts.push(cdh.buffer as ArrayBuffer)
    cdSize += cdh.byteLength
  }

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(4, 0, true)
  ev.setUint16(6, 0, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, offset, true)
  ev.setUint16(20, 0, true)
  parts.push(eocd.buffer)

  return new Blob(parts, { type: 'application/zip' })
}

async function inflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('当前环境不支持解压 Deflate 格式备份，请使用应用原生的 .earcard.zip 备份')
  }
  const stream = new Blob([toArrayBufferPart(compressed)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
  const buf = await new Response(stream).arrayBuffer()
  return new Uint8Array(buf)
}

export async function readZipEntries(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  if (buffer.byteLength < 22) {
    throw new Error('备份文件不完整或不是有效的 ZIP 文件')
  }

  // 从末尾向前查找 EOCD 签名 0x06054b50（允许最大 65535 字节注释）
  const minPos = Math.max(0, buffer.byteLength - 65557)
  let eocdPos = -1
  for (let i = buffer.byteLength - 22; i >= minPos; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdPos = i
      break
    }
  }
  if (eocdPos < 0) {
    throw new Error('未识别到 ZIP 目录信息，请确认选择的是 EarCard 备份文件')
  }

  const totalEntries = view.getUint16(eocdPos + 10, true)
  const cdOffset = view.getUint32(eocdPos + 16, true)
  const result = new Map<string, Uint8Array>()

  let ptr = cdOffset
  for (let i = 0; i < totalEntries; i++) {
    if (ptr + 46 > buffer.byteLength || view.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error('备份文件目录已损坏')
    }
    const method = view.getUint16(ptr + 10, true)
    const expectedCrc = view.getUint32(ptr + 16, true)
    const compSize = view.getUint32(ptr + 20, true)
    const nameLen = view.getUint16(ptr + 28, true)
    const extraLen = view.getUint16(ptr + 30, true)
    const commentLen = view.getUint16(ptr + 32, true)
    const localOffset = view.getUint32(ptr + 42, true)

    const nameBytes = bytes.subarray(ptr + 46, ptr + 46 + nameLen)
    const name = decoder.decode(nameBytes)
    ptr += 46 + nameLen + extraLen + commentLen

    // 跳过目录条目
    if (name.endsWith('/')) continue

    if (localOffset + 30 > buffer.byteLength || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`备份条目「${name}」文件头已损坏`)
    }
    const lNameLen = view.getUint16(localOffset + 26, true)
    const lExtraLen = view.getUint16(localOffset + 28, true)
    const dataStart = localOffset + 30 + lNameLen + lExtraLen
    const dataEnd = dataStart + compSize
    if (dataEnd > buffer.byteLength) {
      throw new Error(`备份条目「${name}」数据不完整`)
    }

    const slice = bytes.subarray(dataStart, dataEnd)
    let out: Uint8Array
    if (method === 0) {
      out = slice
    } else if (method === 8) {
      out = await inflateRaw(slice)
    } else {
      throw new Error(`不支持的压缩方式 (${method})：${name}`)
    }

    const actualCrc = crc32(out)
    if (actualCrc !== expectedCrc) {
      throw new Error(`备份条目「${name}」校验失败，文件可能已损坏`)
    }
    result.set(name, out)
  }

  return result
}
