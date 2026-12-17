import { FONT_STACK, mono } from './tokens'
import type { Palette } from './tokens'
import type { Ctx2D } from './text'

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

const imageCache = new Map<string, Promise<HTMLImageElement>>()

export function loadImage(url: string): Promise<HTMLImageElement> {
  let p = imageCache.get(url)
  if (!p) {
    p = new Promise((resolve, reject) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error(`封面加载失败：${url}`))
      img.src = url
    })
    imageCache.set(url, p)
  }
  return p
}

function roundRectPath(ctx: Ctx2D, r: Rect, radius: number) {
  const rad = Math.min(radius, r.w / 2, r.h / 2)
  ctx.beginPath()
  ctx.moveTo(r.x + rad, r.y)
  ctx.lineTo(r.x + r.w - rad, r.y)
  ctx.arcTo(r.x + r.w, r.y, r.x + r.w, r.y + rad, rad)
  ctx.lineTo(r.x + r.w, r.y + r.h - rad)
  ctx.arcTo(r.x + r.w, r.y + r.h, r.x + r.w - rad, r.y + r.h, rad)
  ctx.lineTo(r.x + rad, r.y + r.h)
  ctx.arcTo(r.x, r.y + r.h, r.x, r.y + r.h - rad, rad)
  ctx.lineTo(r.x, r.y + rad)
  ctx.arcTo(r.x, r.y, r.x + rad, r.y, rad)
  ctx.closePath()
}

/** 按 object-fit: cover 计算源矩形，focus/zoom 预留。 */
function coverSourceRect(img: HTMLImageElement, r: Rect, focusX = 0.5, focusY = 0.5, zoom = 1) {
  const scale = Math.max(r.w / img.naturalWidth, r.h / img.naturalHeight) * zoom
  const sw = r.w / scale
  const sh = r.h / scale
  const sx = Math.min(img.naturalWidth - sw, Math.max(0, img.naturalWidth * focusX - sw / 2))
  const sy = Math.min(img.naturalHeight - sh, Math.max(0, img.naturalHeight * focusY - sh / 2))
  return { sx, sy, sw, sh }
}

function drawImageCover(
  ctx: Ctx2D,
  img: HTMLImageElement,
  r: Rect,
  focusX?: number,
  focusY?: number,
  zoom?: number,
) {
  const { sx, sy, sw, sh } = coverSourceRect(img, r, focusX, focusY, zoom)
  ctx.drawImage(img, sx, sy, sw, sh, r.x, r.y, r.w, r.h)
}

/**
 * 占位框：v2 改成「工程图注记」风格——虚线框改成实线细框 + 中心十字标 + 等宽提示文字，
 * 不再用加号圆环那种 SaaS 表单的暗示。
 */
function fillPlaceholder(ctx: Ctx2D, r: Rect, pal: Palette) {
  roundRectPath(ctx, r, pal.coverRadius)
  ctx.fillStyle = pal.placeholderFill
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = pal.placeholderStroke
  ctx.stroke()

  const cx = r.x + r.w / 2
  const cy = r.y + r.h / 2

  // 中心十字准星
  ctx.save()
  ctx.strokeStyle = pal.placeholderStroke
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(cx - 26, cy - 26)
  ctx.lineTo(cx + 26, cy + 26)
  ctx.moveTo(cx + 26, cy - 26)
  ctx.lineTo(cx - 26, cy + 26)
  ctx.stroke()
  ctx.restore()

  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = pal.textPrimary
  ctx.font = `500 30px ${FONT_STACK}`
  ctx.fillText('点按上传封面图', cx, cy + 84)
  ctx.fillStyle = pal.textLabel
  ctx.font = mono(22, 400)
  ctx.letterSpacing = '1px'
  ctx.fillText('16:9 / 5:3', cx, cy + 128)
  ctx.restore()

  // 四角刻度（像取景框）
  ctx.save()
  ctx.strokeStyle = pal.textLabel
  ctx.lineWidth = 3
  const len = 34
  const inset = 18
  const corners: [number, number, number, number][] = [
    [r.x + inset, r.y + inset, 1, 1],
    [r.x + r.w - inset, r.y + inset, -1, 1],
    [r.x + inset, r.y + r.h - inset, 1, -1],
    [r.x + r.w - inset, r.y + r.h - inset, -1, -1],
  ]
  for (const [x, y, dx, dy] of corners) {
    ctx.beginPath()
    ctx.moveTo(x, y + dy * len)
    ctx.lineTo(x, y)
    ctx.lineTo(x + dx * len, y)
    ctx.stroke()
  }
  ctx.restore()
}

export interface CoverOptions {
  radius: number
  feather: number
  img?: HTMLImageElement | null
  focusX?: number
  focusY?: number
  zoom?: number
}

export function drawCover(ctx: Ctx2D, r: Rect, pal: Palette, opts: CoverOptions) {
  const { radius, feather, img } = opts

  if (!img) {
    ctx.save()
    roundRectPath(ctx, r, radius)
    ctx.clip()
    fillPlaceholder(ctx, r, pal)
    ctx.restore()
    return
  }

  if (feather > 0) {
    // 底部羽化：先离屏绘制，再用渐变做 destination-in 遮罩，避免污染主画布
    const off = document.createElement('canvas')
    off.width = Math.round(r.w)
    off.height = Math.round(r.h)
    const octx = off.getContext('2d')
    if (octx) {
      drawImageCover(
        octx,
        img,
        { x: 0, y: 0, w: off.width, h: off.height },
        opts.focusX,
        opts.focusY,
        opts.zoom,
      )
      const g = octx.createLinearGradient(0, off.height - feather, 0, off.height)
      g.addColorStop(0, 'rgba(0,0,0,1)')
      g.addColorStop(1, 'rgba(0,0,0,0)')
      octx.globalCompositeOperation = 'destination-in'
      octx.fillStyle = g
      octx.fillRect(0, 0, off.width, off.height)
      octx.globalCompositeOperation = 'source-over'
      ctx.save()
      roundRectPath(ctx, r, radius)
      ctx.clip()
      ctx.drawImage(off, r.x, r.y, r.w, r.h)
      ctx.restore()
    }
    return
  }

  ctx.save()
  roundRectPath(ctx, r, radius)
  ctx.clip()
  drawImageCover(ctx, img, r, opts.focusX, opts.focusY, opts.zoom)
  ctx.restore()
}
