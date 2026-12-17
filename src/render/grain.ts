/**
 * 纸张肌理：药膜光晕 + 胶片颗粒 + 内缘细线。
 * 导出时一起烘焙进 PNG，给成品图一点「印刷品/胶片」的触感，
 * 这是 SuperLamzu 视觉语言里最容易迁移到静态图上的质感层。
 */
import type { Ctx2D } from './text'
import type { Palette } from './tokens'

let tile: HTMLCanvasElement | null = null
let tileSeed = -1

/** 256×256 可平铺噪点图（一次生成，全局复用）。 */
function noiseTile(alpha: number): HTMLCanvasElement {
  const key = Math.round(alpha * 1000)
  if (tile && tileSeed === key) return tile
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const ctx = c.getContext('2d')
  if (!ctx) return c
  const data = ctx.createImageData(256, 256)
  const a = Math.round(alpha * 255)
  for (let i = 0; i < 256 * 256; i++) {
    const v = 128 + (Math.random() - 0.5) * 255
    data.data[i * 4] = v
    data.data[i * 4 + 1] = v
    data.data[i * 4 + 2] = v
    data.data[i * 4 + 3] = a * (0.35 + Math.random() * 0.65)
  }
  ctx.putImageData(data, 0, 0)
  tile = c
  tileSeed = key
  return c
}

export function drawPaper(ctx: Ctx2D, w: number, h: number, pal: Palette) {
  // 药膜光晕：中心偏上提亮，四角压暗，像纸张被侧光打到
  const glow = ctx.createRadialGradient(w / 2, h * 0.32, 0, w / 2, h * 0.32, Math.max(w, h) * 0.85)
  glow.addColorStop(0, pal.paperLight)
  glow.addColorStop(0.55, 'rgba(0, 0, 0, 0)')
  glow.addColorStop(1, pal.paperShade)
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, w, h)

  // 胶片颗粒：overlay 混合，让噪点随底色明暗变成明暗颗粒
  if (pal.grainAlpha > 0 && typeof ctx.createPattern === 'function') {
    const pat = ctx.createPattern(noiseTile(pal.grainAlpha), 'repeat')
    if (pat) {
      ctx.save()
      ctx.globalCompositeOperation = 'overlay'
      ctx.fillStyle = pat
      ctx.fillRect(0, 0, w, h)
      ctx.restore()
    }
  }

  // 内缘细线：距边 18px 的 1.5px 描边，收住整张图
  ctx.save()
  ctx.strokeStyle = pal.hairline
  ctx.lineWidth = 1.5
  ctx.strokeRect(18, 18, w - 36, h - 36)
  ctx.restore()
}
