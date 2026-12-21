/**
 * 图片压缩、缩略图生成、去重哈希与 Object URL 内存缓存。
 * 目标：把手机原图压到长边 1600px JPEG 存入 media Blob 表，列表只持 480px 轻缩略图。
 */

export const COVER_MAX_EDGE = 1600
export const COVER_QUALITY = 0.86
export const THUMB_MAX_EDGE = 360
export const THUMB_QUALITY = 0.74
export const AVATAR_MAX_EDGE = 256
export const AVATAR_QUALITY = 0.84
export const INLINE_SVG_LIMIT = 32_000
export const OVERSIZED_DATA_URL_LIMIT = 40_000
export const OVERSIZED_AVATAR_LIMIT = 48_000

const pendingCovers = new Map<string, { blob: Blob; thumbDataUrl: string }>()
const mediaIdToUrl = new Map<string, string>()
const urlToMediaId = new Map<string, string>()

export function isSvgDataUrl(url?: string): boolean {
  if (!url) return false
  return /^data:image\/svg\+xml[;,]/i.test(url.trim())
}

export function isRasterDataUrl(url?: string): boolean {
  if (!url) return false
  const s = url.trim()
  return /^data:image\/(?!svg\+xml)/i.test(s)
}

export function isOversizedRasterDataUrl(url?: string, limit = OVERSIZED_DATA_URL_LIMIT): boolean {
  return Boolean(url && isRasterDataUrl(url) && url.length > limit)
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) throw new Error('无效的图片 data URL')
  const header = dataUrl.slice(0, comma)
  const payload = dataUrl.slice(comma + 1)
  const mimeMatch = header.match(/^data:([^;,]+)/i)
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream'
  if (/;base64/i.test(header)) {
    const clean = payload.replace(/\s+/g, '')
    const bin = atob(clean)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    return new Blob([bytes], { type: mime })
  }
  const decoded = decodeURIComponent(payload)
  return new Blob([decoded], { type: mime })
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader()
    fr.onload = () => resolve(String(fr.result))
    fr.onerror = () => reject(new Error('图片读取失败'))
    fr.readAsDataURL(blob)
  })
}

export function mimeToExt(mime?: string): string {
  const m = (mime || '').toLowerCase()
  if (m.includes('png')) return 'png'
  if (m.includes('webp')) return 'webp'
  if (m.includes('svg')) return 'svg'
  if (m.includes('gif')) return 'gif'
  if (m.includes('avif')) return 'avif'
  return 'jpg'
}

export function extToMime(ext?: string): string {
  const e = (ext || '').toLowerCase().replace(/^\./, '')
  if (e === 'png') return 'image/png'
  if (e === 'webp') return 'image/webp'
  if (e === 'svg') return 'image/svg+xml'
  if (e === 'gif') return 'image/gif'
  if (e === 'avif') return 'image/avif'
  return 'image/jpeg'
}

export async function hashBlob(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer()
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const digest = await crypto.subtle.digest('SHA-256', buf)
      const bytes = new Uint8Array(digest)
      let hex = ''
      for (let i = 0; i < 16; i++) hex += bytes[i].toString(16).padStart(2, '0')
      return `m_${hex}`
    }
  } catch {
    /* WebView 非安全上下文下退回到确定性 FNV-1a */
  }
  const bytes = new Uint8Array(buf)
  let h1 = 0x811c9dc5 >>> 0
  let h2 = 0x01000193 >>> 0
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i]
    h1 = Math.imul(h1, 0x01000193) >>> 0
    h2 ^= bytes[i]
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0
  }
  return `m_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}${bytes.length.toString(16)}`
}

interface DecodedImage {
  source: CanvasImageSource
  width: number
  height: number
  cleanup: () => void
}

async function decodeImage(blob: Blob): Promise<DecodedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(blob)
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close()
          } catch {
            /* ignore */
          }
        },
      }
    } catch {
      /* 回退到 HTMLImageElement */
    }
  }
  const url = URL.createObjectURL(blob)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('图片解码失败'))
      el.src = url
    })
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(url),
    }
  } catch (err) {
    URL.revokeObjectURL(url)
    throw err
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b)
        else reject(new Error('图片压缩失败'))
      },
      mime,
      quality,
    )
  })
}

export async function compressImageToBlob(
  source: Blob | File | string,
  opts: { maxEdge: number; quality: number; preferPngIfAlpha?: boolean; preferWebp?: boolean },
): Promise<{ blob: Blob; mime: string; width: number; height: number }> {
  if (typeof source === 'string') {
    if (isSvgDataUrl(source)) {
      const svgBlob = dataUrlToBlob(source)
      return { blob: svgBlob, mime: svgBlob.type || 'image/svg+xml', width: 0, height: 0 }
    }
    source = dataUrlToBlob(source)
  }
  if (source.type === 'image/svg+xml') {
    return { blob: source, mime: 'image/svg+xml', width: 0, height: 0 }
  }

  const decoded = await decodeImage(source)
  try {
    const srcW = Math.max(1, decoded.width)
    const srcH = Math.max(1, decoded.height)
    const scale = Math.min(1, opts.maxEdge / Math.max(srcW, srcH))
    const width = Math.max(1, Math.round(srcW * scale))
    const height = Math.max(1, Math.round(srcH * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('无法创建画布上下文')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'

    const keepPng = Boolean(
      opts.preferPngIfAlpha && (source.type === 'image/png' || source.type === 'image/webp'),
    )
    if (!keepPng) {
      // JPEG/WebP 缩略图无透明通道时提前铺底避免透明 PNG 转黑底
      ctx.fillStyle = '#FFFFFF'
      ctx.fillRect(0, 0, width, height)
    }
    ctx.drawImage(decoded.source, 0, 0, width, height)

    if (opts.preferWebp && !keepPng) {
      try {
        const webpBlob = await canvasToBlob(canvas, 'image/webp', opts.quality)
        if (webpBlob.type === 'image/webp') {
          return { blob: webpBlob, mime: 'image/webp', width, height }
        }
      } catch {
        /* 浏览器不支持 WebP 编码时回退至 JPEG */
      }
    }

    const mime = keepPng ? 'image/png' : 'image/jpeg'
    const blob = await canvasToBlob(canvas, mime, opts.quality)
    return { blob, mime, width, height }
  } finally {
    decoded.cleanup()
  }
}

export async function processCoverFile(
  file: File,
): Promise<{ fullBlob: Blob; thumbDataUrl: string; previewUrl: string }> {
  if (file.type === 'image/svg+xml') {
    const previewUrl = URL.createObjectURL(file)
    const thumbDataUrl = await blobToDataUrl(file)
    pendingCovers.set(previewUrl, { blob: file, thumbDataUrl })
    return { fullBlob: file, thumbDataUrl, previewUrl }
  }
  const full = await compressImageToBlob(file, {
    maxEdge: COVER_MAX_EDGE,
    quality: COVER_QUALITY,
  })
  const thumb = await compressImageToBlob(full.blob, {
    maxEdge: THUMB_MAX_EDGE,
    quality: THUMB_QUALITY,
    preferWebp: true,
  })
  const thumbDataUrl = await blobToDataUrl(thumb.blob)
  const previewUrl = URL.createObjectURL(full.blob)
  pendingCovers.set(previewUrl, { blob: full.blob, thumbDataUrl })
  return { fullBlob: full.blob, thumbDataUrl, previewUrl }
}

export async function processCoverDataUrl(
  dataUrl: string,
): Promise<{ fullBlob: Blob; thumbDataUrl: string }> {
  const full = await compressImageToBlob(dataUrl, {
    maxEdge: COVER_MAX_EDGE,
    quality: COVER_QUALITY,
  })
  const thumb = await compressImageToBlob(full.blob, {
    maxEdge: THUMB_MAX_EDGE,
    quality: THUMB_QUALITY,
    preferWebp: true,
  })
  const thumbDataUrl = await blobToDataUrl(thumb.blob)
  return { fullBlob: full.blob, thumbDataUrl }
}

export async function processCoverBlob(
  blob: Blob,
): Promise<{ fullBlob: Blob; thumbDataUrl: string }> {
  const full = await compressImageToBlob(blob, {
    maxEdge: COVER_MAX_EDGE,
    quality: COVER_QUALITY,
  })
  const thumb = await compressImageToBlob(full.blob, {
    maxEdge: THUMB_MAX_EDGE,
    quality: THUMB_QUALITY,
    preferWebp: true,
  })
  const thumbDataUrl = await blobToDataUrl(thumb.blob)
  return { fullBlob: full.blob, thumbDataUrl }
}

export async function processAvatarFile(file: File): Promise<string> {
  if (file.type === 'image/svg+xml') {
    return blobToDataUrl(file)
  }
  const tryPng = file.type === 'image/png' || file.type === 'image/webp'
  if (tryPng) {
    const pngRes = await compressImageToBlob(file, {
      maxEdge: AVATAR_MAX_EDGE,
      quality: AVATAR_QUALITY,
      preferPngIfAlpha: true,
    })
    if (pngRes.blob.size <= 48_000) {
      return blobToDataUrl(pngRes.blob)
    }
  }
  const jpgRes = await compressImageToBlob(file, {
    maxEdge: AVATAR_MAX_EDGE,
    quality: AVATAR_QUALITY,
  })
  return blobToDataUrl(jpgRes.blob)
}

export async function compressOversizedAvatar(dataUrl?: string): Promise<string | undefined> {
  if (!dataUrl || !isOversizedRasterDataUrl(dataUrl, OVERSIZED_AVATAR_LIMIT)) return dataUrl
  try {
    const res = await compressImageToBlob(dataUrl, {
      maxEdge: AVATAR_MAX_EDGE,
      quality: AVATAR_QUALITY,
    })
    return await blobToDataUrl(res.blob)
  } catch {
    return dataUrl
  }
}

export function getPendingCover(url: string): { blob: Blob; thumbDataUrl: string } | undefined {
  return pendingCovers.get(url)
}

export function bindPendingCoverToMediaId(url: string, mediaId: string): void {
  const existing = mediaIdToUrl.get(mediaId)
  if (existing && existing !== url) {
    urlToMediaId.delete(existing)
  }
  mediaIdToUrl.set(mediaId, url)
  urlToMediaId.set(url, mediaId)
  pendingCovers.delete(url)
}

export function registerMediaObjectUrl(mediaId: string, blob: Blob): string {
  const existing = mediaIdToUrl.get(mediaId)
  if (existing) return existing
  const url = URL.createObjectURL(blob)
  mediaIdToUrl.set(mediaId, url)
  urlToMediaId.set(url, mediaId)
  return url
}

export function getMediaIdForUrl(url?: string): string | undefined {
  if (!url) return undefined
  return urlToMediaId.get(url)
}

export function revokeAllMediaUrls(): void {
  const seen = new Set<string>()
  for (const url of mediaIdToUrl.values()) {
    if (!seen.has(url)) {
      seen.add(url)
      URL.revokeObjectURL(url)
    }
  }
  for (const url of pendingCovers.keys()) {
    if (!seen.has(url)) {
      seen.add(url)
      URL.revokeObjectURL(url)
    }
  }
  mediaIdToUrl.clear()
  urlToMediaId.clear()
  pendingCovers.clear()
}
