import { METRICS, mono } from './tokens'
import type { Palette } from './tokens'
import type { RadarValues } from './types'

export type Ctx2D = CanvasRenderingContext2D

/** 五轴角度：高频在正上方，顺时针 中频/低频/声场/素质。 */
const AXES: { key: keyof RadarValues; label: string; deg: number }[] = [
  { key: 'treble', label: '高频', deg: -90 },
  { key: 'mid', label: '中频', deg: -18 },
  { key: 'bass', label: '低频', deg: 54 },
  { key: 'soundstage', label: '声场', deg: 126 },
  { key: 'quality', label: '素质', deg: 198 },
]

const rad = (deg: number) => (deg * Math.PI) / 180

function pt(cx: number, cy: number, deg: number, r: number): [number, number] {
  const a = rad(deg)
  return [cx + Math.cos(a) * r, cy + Math.sin(a) * r]
}

export interface RadarOptions {
  radius?: number
  labelFont?: string
  scoreFont?: string
  withLabels?: boolean
}

const SIN54 = Math.sin((54 * Math.PI) / 180)

/** 轴标签是「中文名 + 小数读数」两行，返回两行墨迹合计高度。 */
export function radarLabelBlock(
  labelFont = METRICS.radarLabelFont,
  scoreFont = METRICS.radarScoreFont,
): number {
  return 0.45 * labelFont + 0.18 * labelFont + 0.45 * scoreFont
}

/**
 * 雷达块整体高度（含上下轴标签）。
 * 盒顶与顶部标签墨迹顶对齐：H/2 = radius + gap + 标签块半高。
 */
export function radarBlockHeight(radius = METRICS.radarRadius, withLabels = true): number {
  if (!withLabels) return radius * 2
  return 2 * (radius + METRICS.radarLabelGap + radarLabelBlock() / 2)
}

/** 盒顶 → 顶部标签墨迹顶（按上述定义恒为 0）。 */
export function radarInkTop(): number {
  return 0
}

/** 底部轴标签墨迹底 → 盒底：底轴 54°/126° 的纵向半径是 sin54°×(radius+gap)。 */
export function radarInkBottom(radius = METRICS.radarRadius): number {
  return (radius + METRICS.radarLabelGapBottom) * (1 - SIN54)
}

/**
 * v2 画法：网格是实线极细线（1.5px），不再用虚线——虚线在大图上会显脏；
 * 最外圈最实、内圈逐级减弱；数据面用信号红细描边 + 半透明填充，顶点是「红环挖空」的小铆钉。
 */
export function drawRadar(
  ctx: Ctx2D,
  cx: number,
  cy: number,
  values: RadarValues,
  pal: Palette,
  opts: RadarOptions = {},
) {
  const radius = opts.radius ?? METRICS.radarRadius
  const withLabels = opts.withLabels ?? true
  const labelFont = opts.labelFont ?? `400 ${METRICS.radarLabelFont}px system-ui`
  const scoreFont = opts.scoreFont ?? mono(METRICS.radarScoreFont, 500)
  // 标签与读数的字号随雷达半径一起缩放（画布 1080 基准），否则小半径档位标签会顶到数据面
  const ui = radius / METRICS.radarRadius

  // 同心五边形网格
  ctx.save()
  ctx.lineWidth = METRICS.radarGridWidth
  for (let ring = 1; ring <= METRICS.radarRings; ring++) {
    const r = (radius * ring) / METRICS.radarRings
    ctx.globalAlpha = ring === METRICS.radarRings ? 1 : 0.5
    ctx.strokeStyle = pal.radarGrid
    ctx.beginPath()
    AXES.forEach((axis, i) => {
      const [x, y] = pt(cx, cy, axis.deg, r)
      if (i === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    })
    ctx.closePath()
    ctx.stroke()
  }
  ctx.restore()

  // 轴线
  ctx.save()
  ctx.lineWidth = 1.5
  ctx.strokeStyle = pal.radarAxis
  AXES.forEach((axis) => {
    const [x, y] = pt(cx, cy, axis.deg, radius)
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.lineTo(x, y)
    ctx.stroke()
  })
  ctx.restore()

  // 数据面
  const dataPts = AXES.map((axis) => pt(cx, cy, axis.deg, (radius * clamp05(values[axis.key] ?? 0)) / 5))
  ctx.save()
  ctx.beginPath()
  dataPts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
  ctx.closePath()
  ctx.fillStyle = pal.radarFill
  ctx.fill()
  ctx.lineWidth = METRICS.radarLineWidth
  ctx.lineJoin = 'miter'
  ctx.miterLimit = 10
  ctx.strokeStyle = pal.radarStroke
  ctx.stroke()
  ctx.restore()

  // 顶点：红环 + 挖空
  ctx.save()
  dataPts.forEach(([x, y]) => {
    ctx.beginPath()
    ctx.arc(x, y, METRICS.radarDotR, 0, Math.PI * 2)
    ctx.fillStyle = pal.accent
    ctx.fill()
    if (pal.dotInner !== pal.dotOuter) {
      ctx.beginPath()
      ctx.arc(x, y, METRICS.radarDotR * 0.5, 0, Math.PI * 2)
      ctx.fillStyle = pal.dotInner
      ctx.fill()
    }
  })
  ctx.restore()

  // 轴标签：中文名 400 字重 + 等宽读数（强调红）——「标签普通、数值醒目」
  if (withLabels) {
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const block = radarLabelBlock(
      METRICS.radarLabelFont * ui * 1.15,
      METRICS.radarScoreFont * ui * 1.15,
    )
    AXES.forEach((axis) => {
      // 标签按径向排布，但左右两轴的标签宽度比纵向轴大，外推距离按「该方向 cos 分量」补偿
      const cosPart = Math.abs(Math.cos(rad(axis.deg)))
      const sinPart = Math.abs(Math.sin(rad(axis.deg)))
      const gap =
        METRICS.radarLabelGap + cosPart * METRICS.radarLabelFont * 0.55
      const r = radius + gap + sinPart * block * 0.14
      const [x, y] = pt(cx, cy, axis.deg, r)
      const score = clamp05(values[axis.key] ?? 0)
      const dirY = Math.sin(rad(axis.deg)) < 0 ? -1 : 1

      const labelH = 0.45 * METRICS.radarLabelFont * ui * 1.15
      const scoreH = 0.45 * METRICS.radarScoreFont * ui * 1.15
      // 标签块的一端贴在锚点外侧（上侧向上长、下侧向下长），读数永远排在名字下面更靠近锚点
      const outer = y + dirY * 0.5 * block
      const labelY = outer - dirY * (labelH + (dirY < 0 ? block : 0))
      const scoreY = labelY + dirY * (0.45 * METRICS.radarLabelFont + 0.12 * METRICS.radarLabelFont + scoreH)

      ctx.font = labelFont
      ctx.fillStyle = pal.textLabel
      ctx.fillText(axis.label, x, labelY)

      ctx.font = scoreFont
      ctx.fillStyle = pal.accent
      ctx.fillText(score.toFixed(1), x, scoreY)
    })
    ctx.restore()
  }
}

function clamp05(v: number): number {
  if (!Number.isFinite(v)) return 0
  return Math.min(5, Math.max(0, v))
}
