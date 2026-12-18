import { FIT, INK_GAPS, METRICS, PAGE, RATIOS, font, mono } from './tokens'
import type { RatioKey } from './tokens'
import { wrapText } from './text'
import type { Ctx2D } from './text'
import { formatPrice } from './types'
import type { CardModel, PriceLayout } from './types'
import { radarBlockHeight, radarInkBottom, radarInkTop } from './radar'

const CONTENT_W = METRICS.width - METRICS.textInset * 2
const RATING_COL_W = 336
const COMPACT_RATING_COL_W = 224
const HEADER_GAP = 32

export function isFullWidthHeaderStyle(style?: CardModel['scoreStyle']) {
  const s = style ?? 'current'
  return (
    s === 'current' ||
    s === 'cover-overlay' ||
    s === 'struct-1a-ink' ||
    s === 'struct-1a-order' ||
    s === 'struct-1a-capsule' ||
    s === 'struct-eyebrow' ||
    s === 'struct-eyebrow-bold' ||
    s === 'struct-eyebrow-pill' ||
    s === 'struct-spec-right' ||
    s === 'struct-inline-title' ||
    s === 'struct-score-band' ||
    s === 'struct-band-open' ||
    s === 'struct-band-centered'
  )
}

export function isCompactFractionStyle(style?: CardModel['scoreStyle']) {
  const s = style ?? 'current'
  return (
    s === 'editorial-fraction' ||
    s === 'grid-stack' ||
    s === 'grid-stack-div' ||
    s === 'grid-span' ||
    s === 'compact-nodivider' ||
    s === 'compact-balanced' ||
    s === 'compact-balanced-tight' ||
    s === 'compact-follow' ||
    s === 'compact-price-bridge' ||
    s === 'compact-large-nodiv'
  )
}

/** 各块的行盒高度与「墨迹内边距」（盒顶 → 墨迹顶 / 墨迹底 → 盒底）。 */
interface Box {
  top: number
  height: number
  inkTop: number
  inkBottom: number
}

interface TextColBox extends Box {
  x: number
  w: number
}

interface RatingBox extends Box {
  x: number
  w: number
  score: string
  scoreWidth: number
  barsX: number
  barsRight: number
  specX: number
}

export const RATING_BARS = { count: 5, width: 54, gap: 8 }
export const SCORE_LETTER_SPACING = '-3px'

export interface RailMark {
  label: string
  inkTop: number
  inkBottom: number
}

/** 一次排版使用的可变参数（适配阶梯逐级修改这些值）。 */
export interface FitOpts {
  coverH: number
  gapScale: number
  bodyFont: number
  radarRadius: number
  paramRow: number
  paramFont: number
  hideParams: boolean
}

export interface CardLayout {
  height: number
  width: number
  cover: { x: number; y: number; w: number; h: number }
  coverScale: number
  gapScale: number
  bodyFont: number
  bodyLineHeight: number
  bodyLines: string[]
  titleLines: string[]
  paramRow: number
  paramFont: number
  hideParams: boolean
  level: number
  levelNote: string
  priceLayout: PriceLayout
  rails: RailMark[]
  blocks: {
    brand: Box
    eyebrow: TextColBox | null
    title: TextColBox
    spec: TextColBox
    price: TextColBox | null
    rating: RatingBox
    body: Box
    params: Box | null
    radar: { top: number; height: number; cx: number; cy: number; radius: number }
    divider: Box
    footer: Box
  }
  overflow: boolean
}

function inkInset(boxHeight: number, fontPx: number) {
  const ink = fontPx * 0.9
  const pad = Math.max(0, (boxHeight - ink) / 2)
  return { top: pad, bottom: pad }
}

/** 正文行高与字号的固定比例（41 → 64）。 */
const bodyLineHeight = (f: number) => Math.round(f * 1.56)

function measureRating(ctx: Ctx2D, model: CardModel) {
  const rounded = Math.round(model.stars * 10) / 10
  const score = model.stars > 0 ? rounded.toFixed(1) : model.placeholders === false ? '0.0' : '—'
  ctx.save()
  ctx.font = scoreFont()
  ctx.letterSpacing = SCORE_LETTER_SPACING
  const scoreWidth = ctx.measureText(score).width
  ctx.restore()
  const right = METRICS.width - METRICS.textInset
  const colW = isCompactFractionStyle(model.scoreStyle) ? COMPACT_RATING_COL_W : RATING_COL_W
  const x = right - colW
  const { count, width, gap } = RATING_BARS
  const barsW = count * width + (count - 1) * gap
  const barsX = right - barsW
  const barsRight = right
  return { x, w: colW, score, scoreWidth, barsX, barsRight, specX: METRICS.textInset }
}

export const BASE_OPTS: FitOpts = {
  coverH: METRICS.coverHeight,
  gapScale: 1,
  bodyFont: METRICS.bodyFont,
  radarRadius: METRICS.radarRadius,
  paramRow: METRICS.paramRowHeight,
  paramFont: METRICS.paramFont,
  hideParams: false,
}

/**
 * 适配阶梯：从「原尺寸」逐级压缩，取第一个能装下的档位。
 * 顺序＝先牺牲留白，再牺牲图区高度与字号，最后才牺牲内容（隐藏参数网格）。
 */
const LADDER: { note: string; ops: Partial<FitOpts> }[] = [
  { note: '原尺寸', ops: {} },
  { note: '段距压缩至 0.85×', ops: { gapScale: 0.85 } },
  { note: '正文降到 39px', ops: { bodyFont: 39 } },
  { note: '雷达缩到 186', ops: { radarRadius: 186 } },
  { note: '参数网格紧凑（行高 58 / 字号 29）', ops: { paramRow: 58, paramFont: 29 } },
  { note: '段距压缩至 0.74×', ops: { gapScale: 0.74 } },
  { note: '正文降到 36px', ops: { bodyFont: 36 } },
  { note: '图区压到 88%', ops: { coverH: Math.round(METRICS.coverHeight * 0.88) } },
  { note: '隐藏参数网格', ops: { hideParams: true } },
  { note: '雷达缩到 158', ops: { radarRadius: 158 } },
  { note: '段距压缩至 0.62×', ops: { gapScale: 0.62 } },
  { note: '段距压缩至 0.54×', ops: { gapScale: 0.54 } },
  { note: '正文降到 32px', ops: { bodyFont: 32 } },
  { note: '正文降到 30px', ops: { bodyFont: 30 } },
  { note: '雷达缩到 130', ops: { radarRadius: 130 } },
  { note: '图区压到 80%', ops: { coverH: Math.round(METRICS.coverHeight * 0.8) } },
  { note: '段距压缩至 0.5×', ops: { gapScale: 0.5 } },
  { note: '图区压到 72%', ops: { coverH: Math.round(METRICS.coverHeight * 0.72) } },
  { note: '正文降到 28px', ops: { bodyFont: 28 } },
  { note: '雷达缩到 110', ops: { radarRadius: 110 } },
  { note: '图区压到 64%', ops: { coverH: Math.round(METRICS.coverHeight * 0.64) } },
  { note: '正文降到 26px', ops: { bodyFont: 26 } },
  { note: '雷达缩到 90', ops: { radarRadius: 90 } },
  { note: '图区压到 55%', ops: { coverH: Math.round(METRICS.coverHeight * 0.55) } },
  { note: '雷达缩到 70', ops: { radarRadius: 70 } },
  { note: '图区压到 45%', ops: { coverH: Math.round(METRICS.coverHeight * 0.45) } },
]

/** 中文行孤字阈值：一行末尾只剩 1–2 个字单元时，把前一个单元拉下来。 */
const ORPHAN_MAX = 2

const BRANDLESS_BOOST = 1

function computeLayout(
  ctx: Ctx2D,
  model: CardModel,
  targetHeight: number,
  o: FitOpts,
  levelNote = '',
): CardLayout {
  const hasBrand =
    Boolean(model.placeholders) ||
    Boolean((model.brand ?? '').trim()) ||
    Boolean(model.brandLogoUrl) ||
    Boolean((model.pill ?? '').trim())
  const boost = BRANDLESS_BOOST && !hasBrand
  const bodyFont = o.bodyFont + (boost ? 2 : 0)
  const paramRow = o.paramRow + (boost ? 8 : 0)
  const paramFont = o.paramFont + (boost ? 2 : 0)
  const radarRadius = o.radarRadius + (boost ? 26 : 0)
  const coverH = boost ? Math.round(o.coverH * 1.15) : o.coverH

  const g = (key: keyof typeof INK_GAPS) => INK_GAPS[key] * o.gapScale
  let cursor = PAGE.top

  // C 式顶部刊头：在封面之前占一行（仅当存在品牌/角标或处于占位编辑态时显示）
  const brandBox = METRICS.brandLineHeight
  const brandInk = {
    top: (brandBox - METRICS.brandInk) / 2,
    bottom: (brandBox - METRICS.brandInk) / 2,
  }
  const brand: Box = hasBrand
    ? { top: cursor, height: brandBox, inkTop: brandInk.top, inkBottom: brandInk.bottom }
    : { top: cursor, height: 0, inkTop: 0, inkBottom: 0 }

  if (hasBrand) {
    cursor += brandBox + Math.round(g('coverToBrand') * 0.78)
  }

  // 封面框
  const cover = {
    x: METRICS.coverInset,
    y: cursor,
    w: METRICS.width - METRICS.coverInset * 2,
    h: coverH,
  }
  cursor += coverH

  // B 式分栏主头：左栏（可选眉标 + 标题 + 规格 + 可选售价），右栏（紧凑评分 + / 5 + 5 段刻度条）
  const hasPrice = Boolean(formatPrice(model.price))
  const priceLayout: PriceLayout = model.priceLayout ?? 'prefix-inline'
  const style = model.scoreStyle ?? 'current'
  const isFullWidthHeader = isFullWidthHeaderStyle(style)
  const isTightBalanced = style === 'compact-balanced-tight'
  const isCompactFraction = isCompactFractionStyle(style)
  const ratingColW = isCompactFraction ? COMPACT_RATING_COL_W : RATING_COL_W
  const headerLeftW = isFullWidthHeader ? CONTENT_W : CONTENT_W - ratingColW - HEADER_GAP

  const eyebrowText = (model.eyebrow ?? '').trim()
  const showEyebrow = Boolean(eyebrowText) || model.placeholders !== false
  const coverToEyebrowGap = Math.round(28 * Math.min(o.gapScale, 1.15))
  const eyebrow: TextColBox | null = showEyebrow
    ? {
        x: METRICS.textInset,
        w: headerLeftW,
        top: cursor + coverToEyebrowGap,
        height: METRICS.eyebrowLineHeight,
        inkTop: 4,
        inkBottom: 4,
      }
    : null

  const coverToHeaderGap = INK_GAPS.brandToTitle * Math.min(o.gapScale, 1.15)
  const headerTop = eyebrow
    ? eyebrow.top + eyebrow.height + Math.round(METRICS.eyebrowGap * Math.min(o.gapScale, 1.15))
    : cursor + coverToHeaderGap
  const ratingContentH = isFullWidthHeader
    ? 0
    : hasPrice && priceLayout === 'under-rating'
      ? 172
      : isTightBalanced
        ? 96
        : isCompactFraction
          ? 104
          : 132
  const specBox = hasPrice && priceLayout === 'stacked' ? 36 : isTightBalanced ? 30 : isFullWidthHeader ? 38 : isCompactFraction ? 32 : 40
  const titleSpecGap =
    style === 'struct-1a-order'
      ? 68
      : hasPrice && priceLayout === 'stacked'
        ? 10
        : isFullWidthHeader
          ? 6
          : isCompactFraction
            ? 0
            : 12
  const eyebrowOffset =
    style === 'struct-eyebrow'
      ? 38
      : style === 'struct-eyebrow-pill'
        ? 66
        : 0

  const titleLines = wrapText(ctx, model.title, font(METRICS.titleFont, 700), headerLeftW)
  const titleLineH = isTightBalanced && titleLines.length === 1 ? 66 : METRICS.titleLineHeight
  const titleBox = Math.max(1, titleLines.length) * titleLineH
  const titleInk = inkInset(titleBox, METRICS.titleFont)
  const leftNaturalH = titleBox + titleSpecGap + specBox
  const leftOffsetY =
    !isFullWidthHeader && hasPrice && priceLayout === 'under-rating' && leftNaturalH < ratingContentH
      ? Math.round((ratingContentH - leftNaturalH) / 2)
      : 0

  const title: TextColBox = {
    x: METRICS.textInset,
    w: headerLeftW,
    top: headerTop + leftOffsetY + eyebrowOffset,
    height: titleBox,
    inkTop: titleInk.top,
    inkBottom: titleInk.bottom,
  }

  const naturalSpecTop = title.top + title.height + titleSpecGap
  const alignedSpecTop = headerTop + ratingContentH - specBox
  const specTop =
    isFullWidthHeader || (hasPrice && (priceLayout === 'stacked' || priceLayout === 'under-rating'))
      ? naturalSpecTop
      : Math.max(naturalSpecTop, alignedSpecTop)

  const spec: TextColBox = {
    x: METRICS.textInset,
    w: headerLeftW,
    top: specTop,
    height: specBox,
    inkTop: 0,
    inkBottom: 0,
  }

  const stackedPrice: TextColBox | null =
    hasPrice && priceLayout === 'stacked'
      ? {
          x: METRICS.textInset,
          w: headerLeftW,
          top: spec.top + spec.height + 8,
          height: 38,
          inkTop: 0,
          inkBottom: 0,
        }
      : null

  const leftBottom = stackedPrice ? stackedPrice.top + stackedPrice.height : spec.top + spec.height
  const scoreBandExtra =
    style === 'current' || style === 'struct-1a-ink'
      ? 79
      : style === 'struct-1a-capsule'
        ? 80
        : style === 'struct-eyebrow-bold'
          ? 84
          : style === 'struct-score-band'
            ? 102
            : style === 'struct-band-open' || style === 'struct-band-centered'
              ? 136
              : 0
  const headerH = isFullWidthHeader
    ? Math.max(leftBottom - headerTop + scoreBandExtra, 0)
    : Math.max(ratingContentH, leftBottom - headerTop)
  const ratingMeasured = measureRating(ctx, model)
  const ratingOverride =
    style === 'current' || style === 'struct-1a-ink'
      ? { top: leftBottom + 10, height: 56, x: METRICS.textInset, w: CONTENT_W }
      : style === 'struct-1a-order'
        ? { top: title.top + title.height + 8, height: 52, x: METRICS.textInset, w: CONTENT_W }
        : style === 'struct-1a-capsule'
          ? { top: leftBottom + 16, height: 64, x: METRICS.textInset, w: CONTENT_W }
          : style === 'struct-eyebrow'
      ? { top: headerTop, height: 30, x: METRICS.textInset, w: CONTENT_W }
      : style === 'struct-eyebrow-bold'
        ? { top: leftBottom + 16, height: 68, x: METRICS.textInset, w: CONTENT_W }
        : style === 'struct-eyebrow-pill'
          ? { top: headerTop, height: 50, x: METRICS.textInset, w: CONTENT_W }
          : style === 'struct-score-band'
            ? { top: leftBottom + 20, height: 82, x: METRICS.textInset, w: CONTENT_W }
            : style === 'struct-band-open' || style === 'struct-band-centered'
              ? { top: leftBottom + 24, height: 112, x: METRICS.textInset, w: CONTENT_W }
              : style === 'struct-spec-right'
                ? { top: spec.top, height: spec.height, x: METRICS.width - METRICS.textInset - 220, w: 220 }
                : style === 'struct-inline-title'
                  ? { top: title.top, height: title.height, x: METRICS.textInset, w: CONTENT_W }
                  : {}
  const rating: RatingBox = {
    top: headerTop,
    height: headerH,
    inkTop: 6,
    inkBottom: 6,
    ...ratingMeasured,
    ...ratingOverride,
  }

  const price: TextColBox | null = !hasPrice
    ? null
    : priceLayout === 'under-rating'
      ? {
          x: ratingMeasured.x,
          w: ratingMeasured.w,
          top: headerTop + Math.max(0, Math.round((headerH - ratingContentH) / 2)) + 136,
          height: 34,
          inkTop: 0,
          inkBottom: 0,
        }
      : priceLayout === 'stacked'
        ? stackedPrice
        : { ...spec }

  cursor = headerTop + headerH
  let prevInkBottom = leftBottom >= headerTop + ratingContentH ? spec.inkBottom : rating.inkBottom

  const place = (height: number, inkTop: number, inkBottom: number, gapInk: number): Box => {
    const gap = Math.max(gapInk - prevInkBottom - inkTop, gapInk > 0 ? 0 : gapInk)
    const top = cursor + gap
    cursor = top + height
    prevInkBottom = inkBottom
    return { top, height, inkTop, inkBottom }
  }

  // C 式正文：预留左侧 26px 给信号红竖引线，限制头区到正文的段距不被富余空间过度拉伸
  const bodyLH = bodyLineHeight(bodyFont)
  const bodyLines = model.body
    ? wrapText(ctx, model.body, font(bodyFont, 400), CONTENT_W - 26, ORPHAN_MAX)
    : model.placeholders === false
      ? []
      : ['']
  const bodyBox = bodyLines.length * bodyLH
  const bodyInk = inkInset(bodyLH, bodyFont)
  const headerToBodyGap = INK_GAPS.ratingToBody * Math.min(o.gapScale, 1.06)
  const body: Box = place(bodyBox, bodyInk.top, bodyInk.bottom, headerToBodyGap)

  const rows = Math.max(1, Math.ceil(model.params.length / 2))
  const paramsBox = o.hideParams ? 0 : rows * paramRow
  const paramsInk = o.hideParams ? { top: 0, bottom: 0 } : inkInset(paramRow, paramFont)

  let params: Box | null = null
  if (!o.hideParams) {
    params = place(paramsBox, paramsInk.top, paramsInk.bottom, g('bodyToParams'))
  }

  const radarH = radarBlockHeight(radarRadius, true)
  const radarGapInk = o.hideParams ? g('bodyToParams') + g('paramsToRadar') : g('paramsToRadar')
  const radarTop = cursor + (radarGapInk - prevInkBottom - radarInkTop())
  const radar = {
    top: radarTop,
    height: radarH,
    cx: METRICS.width / 2,
    cy: radarTop + radarH / 2,
    radius: radarRadius,
  }
  cursor = radarTop + radarH
  prevInkBottom = radarInkBottom(radarRadius)

  const divider: Box = place(METRICS.dividerHeight, 0, 0, g('radarToDivider'))
  const footer: Box = place(METRICS.avatarSize, 0, 0, g('dividerToFooter'))

  const natural = cursor + PAGE.bottom

  return {
    height: targetHeight,
    width: METRICS.width,
    cover,
    coverScale: coverH / METRICS.coverHeight,
    gapScale: o.gapScale,
    bodyFont,
    bodyLineHeight: bodyLH,
    bodyLines,
    titleLines,
    paramRow,
    paramFont,
    hideParams: o.hideParams,
    level: 0,
    levelNote,
    priceLayout,
    rails: [],
    blocks: { brand, eyebrow, title, spec, price, rating, body, params, radar, divider, footer },
    overflow: natural > targetHeight + 0.5,
  }
}

/**
 * 把卡片适配到目标高度（1080×{2344|1440|1920}）。
 * 逐级套用 LADDER，取第一个不溢出的档位；仍有富余高度时放大段距（上限 1.5×）。
 */
export function layoutCard(ctx: Ctx2D, model: CardModel, ratio: RatioKey): CardLayout {
  const target = RATIOS[ratio].height
  const total = (l: CardLayout) => l.blocks.footer.top + l.blocks.footer.height + PAGE.bottom

  let opts: FitOpts = { ...BASE_OPTS, hideParams: model.paramsVisible === false }

  if (ratio === 'r3x4') {
    const cover = METRICS.coverHeight
    const pref = model.fitPref ?? 'content'
    if (pref === 'cover') {
      opts = {
        ...opts,
        coverH: Math.round(cover * 0.84),
        radarRadius: 120,
        bodyFont: 30,
        gapScale: 0.6,
        hideParams: true,
      }
    } else if (pref === 'even') {
      opts = {
        ...opts,
        coverH: Math.round(cover * 0.7),
        radarRadius: 140,
        bodyFont: 32,
        gapScale: 0.58,
        hideParams: true,
      }
    } else {
      opts = {
        ...opts,
        coverH: Math.round(cover * 0.62),
        radarRadius: 150,
        bodyFont: 36,
        gapScale: 0.52,
        hideParams: true,
      }
    }
  }

  const steps = LADDER.filter((st) => {
    const o = st.ops
    if (o.coverH !== undefined && o.coverH > opts.coverH) return false
    if (o.bodyFont !== undefined && o.bodyFont > opts.bodyFont) return false
    if (o.radarRadius !== undefined && o.radarRadius > opts.radarRadius) return false
    if (o.gapScale !== undefined && o.gapScale > opts.gapScale) return false
    return true
  })

  let layout: CardLayout | null = null
  let level = 0
  let note = steps[0]?.note ?? ''

  for (const step of steps) {
    opts = { ...opts, ...step.ops }
    level = LADDER.indexOf(step)
    note = step.note
    layout = computeLayout(ctx, model, target, opts, note)
    if (total(layout) <= target + 0.5) break
  }

  if (!layout) layout = computeLayout(ctx, model, target, opts, note)

  const slack = target - total(layout)
  if (!layout.overflow && slack > 0) {
    const gapSum = Object.values(INK_GAPS).reduce((a, b) => a + b, 0)
    const maxExtra = gapSum * (FIT.gapMaxScale - 1)
    const extra = Math.min(slack, maxExtra)
    const grown = computeLayout(
      ctx,
      model,
      target,
      {
        ...opts,
        gapScale: opts.gapScale + extra / gapSum,
      },
      note,
    )
    grown.level = level
    return grown
  }

  layout.level = level
  return layout
}

/** 等宽字体的评分数字字号（供 draw 层复用）。 */
export const scoreFont = () => mono(METRICS.scoreSize, 700)
