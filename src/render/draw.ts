import { EDITOR_FOOTER_ACTIONS, METRICS, PALETTES, RATIOS, font, mono } from './tokens'
import type { Palette, RatioKey } from './tokens'
import { formatPrice } from './types'
import type { CardModel, PriceLayout, ScoreStyle } from './types'
import { drawCover, loadImage } from './cover'
import type { CardLayout } from './layout'
import { isCompactFractionStyle, isFullWidthHeaderStyle, layoutCard, RATING_BARS, SCORE_LETTER_SPACING } from './layout'
import { drawRadar } from './radar'
import { ellipsize, measureText } from './text'
import type { Ctx2D } from './text'
import { drawPaper } from './grain'

/** 头像图片缓存：绘制阶段为同步，加载在 paintCard 里预热。 */
const MAX_AVATAR_CACHE = 24
const avatarCache = new Map<string, HTMLImageElement>()
let reusablePreviewCanvas: HTMLCanvasElement | null = null

function roundRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.lineTo(x + w - rad, y)
  ctx.arcTo(x + w, y, x + w, y + rad, rad)
  ctx.lineTo(x + w, y + h - rad)
  ctx.arcTo(x + w, y + h, x + w - rad, y + h, rad)
  ctx.lineTo(x + rad, y + h)
  ctx.arcTo(x, y + h, x, y + h - rad, rad)
  ctx.lineTo(x, y + rad)
  ctx.arcTo(x, y, x + rad, y, rad)
  ctx.closePath()
}

/**
 * C 式顶部刊头：左侧字标/品牌，右侧「短评」等宽标识，下方一条刊头细线压住封面顶边。
 */
async function drawMasthead(
  ctx: Ctx2D,
  block: { top: number; height: number; inkTop: number; inkBottom: number },
  model: CardModel,
  pal: Palette,
) {
  if (block.height <= 0) return
  const left = METRICS.textInset
  const right = METRICS.width - METRICS.textInset
  const contentW = right - left
  const cy = block.top + (block.height - 10) / 2
  const brandInkH = Math.max(24, block.height - block.inkTop - block.inkBottom - 6)

  let drawnLogo = false
  if (model.brandLogoUrl) {
    try {
      const logo = await loadImage(model.brandLogoUrl)
      const w = (brandInkH * logo.width) / logo.height
      ctx.drawImage(logo, left, cy - brandInkH / 2, w, brandInkH)
      drawnLogo = true
    } catch {
      drawnLogo = false
    }
  }

  const brandText = model.brand || (model.placeholders === false ? '' : '请输入品牌')
  if (!drawnLogo && brandText) {
    ctx.save()
    ctx.font = mono(METRICS.brandFont, 600)
    ctx.fillStyle = model.brand ? pal.textPrimary : pal.textLabel
    if (!model.brand) ctx.globalAlpha = 0.55
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.letterSpacing = `${METRICS.brandLetterSpacing}px`
    ctx.fillText(brandText, left, cy)
    ctx.restore()
  }

  const pillText = model.pill || (model.placeholders === false ? '' : '短评')
  if (pillText) {
    ctx.save()
    ctx.font = mono(METRICS.pillFont, 500)
    ctx.fillStyle = model.pill ? pal.textLabel : pal.textLabel
    if (!model.pill) ctx.globalAlpha = 0.5
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.letterSpacing = '1.2px'
    ctx.fillText(pillText, right, cy)
    ctx.restore()
  }

  ctx.save()
  ctx.fillStyle = pal.divider
  ctx.fillRect(left, block.top + block.height - 2, contentW, 2)
  ctx.restore()
}

/**
 * 封面精修：默认齐边干净画框 + C 式细线框（不强行渐变发灰，保留 layout 里的「渐隐」开关）。
 */
function drawFramedCover(
  ctx: Ctx2D,
  cover: { x: number; y: number; w: number; h: number },
  model: CardModel,
  pal: Palette,
  img: HTMLImageElement | null,
) {
  const feather = model.coverFeather === true ? pal.coverFeather : 0
  drawCover(ctx, cover, pal, {
    radius: pal.coverRadius,
    feather,
    img,
    focusX: model.coverFocusX ?? 0.5,
    focusY: model.coverFocusY ?? 0.5,
    zoom: model.coverZoom ?? 1,
  })
  if (img) {
    ctx.save()
    roundRect(ctx, cover.x, cover.y, cover.w, cover.h, pal.coverRadius)
    ctx.strokeStyle = pal.hairline
    ctx.lineWidth = 1.5
    ctx.stroke()

    if (feather === 0) {
      roundRect(
        ctx,
        cover.x + 8,
        cover.y + 8,
        cover.w - 16,
        cover.h - 16,
        Math.max(2, pal.coverRadius - 4),
      )
      ctx.strokeStyle =
        model.theme === 'dark' ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.34)'
      ctx.lineWidth = 1
      ctx.stroke()
    }
    ctx.restore()
  }
}

/**
 * B 式分栏主头：左侧放标题与型号规格，右侧右对齐大号信号红读数 + 5 段纤细刻度条。
 */
function drawSplitHeader(
  ctx: Ctx2D,
  layout: CardLayout,
  model: CardModel,
  pal: Palette,
) {
  const { eyebrow, title, spec, rating, price } = layout.blocks
  const priceText = formatPrice(model.price)
  const priceLayout = layout.priceLayout

  const style: ScoreStyle = model.scoreStyle ?? 'current'
  let leftInkRight = title.x

  // 标题上方眉标（单行克制小号字，编辑态留空显示淡色占位，导出留空自动收起）
  if (eyebrow) {
    const rawEyebrow = (model.eyebrow ?? '').trim()
    const eyebrowText = rawEyebrow || (model.placeholders === false ? '' : '点此添加眉标（可选）')
    if (eyebrowText) {
      const eyebrowFontSpec = font(METRICS.eyebrowFont, 600)
      const clipped = ellipsize(ctx, eyebrowText, eyebrowFontSpec, eyebrow.w)
      ctx.save()
      ctx.font = eyebrowFontSpec
      ctx.fillStyle = pal.textLabel
      ctx.globalAlpha = rawEyebrow ? 0.92 : 0.46
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.letterSpacing = '1.2px'
      ctx.fillText(clipped, eyebrow.x, eyebrow.top + eyebrow.height / 2)
      ctx.restore()
    }
  }

  // 左侧标题（部分紧凑方案在单行有富余空间时适度放大字号）
  const candidateTitleSizes =
    style === 'compact-balanced-tight'
      ? [70, 66, 62]
      : style === 'compact-balanced'
        ? [66]
        : style === 'compact-large-nodiv'
          ? [64]
          : []
  let titleFontSpec = font(METRICS.titleFont, 700)
  if (candidateTitleSizes.length > 0 && layout.titleLines.length === 1 && layout.titleLines[0]) {
    for (const px of candidateTitleSizes) {
      const candidateSpec = font(px, 700)
      if (measureText(ctx, layout.titleLines[0], candidateSpec) <= title.w - 12) {
        titleFontSpec = candidateSpec
        break
      }
    }
  }

  ctx.save()
  ctx.font = titleFontSpec
  ctx.fillStyle = pal.textPrimary
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.letterSpacing =
    style === 'compact-balanced-tight' || style === 'compact-large-nodiv'
      ? '-1.2px'
      : `${METRICS.titleLetterSpacing}px`
  const lh =
    style === 'compact-balanced-tight' && layout.titleLines.length === 1
      ? 66
      : METRICS.titleLineHeight
  let lastLineEndX = title.x
  let lastLineCy = title.top + lh / 2
  layout.titleLines.forEach((line, i) => {
    const y = title.top + lh / 2 + i * lh
    if (line) {
      ctx.fillText(line, title.x, y)
      const lineEnd = title.x + measureText(ctx, line, titleFontSpec)
      leftInkRight = Math.max(leftInkRight, lineEnd)
      lastLineEndX = lineEnd
      lastLineCy = y
    } else if (model.placeholders !== false) {
      ctx.save()
      ctx.globalAlpha = 0.55
      ctx.fillStyle = pal.textLabel
      ctx.fillText('请输入标题', title.x, y)
      ctx.restore()
      lastLineEndX = title.x + measureText(ctx, '请输入标题', titleFontSpec)
      lastLineCy = y
    }
  })
  ctx.restore()

  // 为需要共享规格行的结构预留右侧宽度，避免长规格撞到右侧轻评分/回落胶囊
  let reservedSpecRight = 0
  let inlinePillOnTitle = true
  let inlinePillWidth = 0
  if (style === 'struct-spec-right') {
    const eqW = 5 * 5.5 + 4 * 3.5
    ctx.save()
    ctx.font = mono(28, 700)
    ctx.letterSpacing = '-0.5px'
    const sW = ctx.measureText(rating.score).width
    ctx.restore()
    const dW = measureText(ctx, '/ 5', mono(20, 500))
    reservedSpecRight = Math.ceil(eqW + 10 + sW + 5 + dW) + 28
  } else if (style === 'struct-inline-title') {
    const sW = sansScoreWidth(ctx, rating.score, 30)
    const dW = measureText(ctx, '/5', mono(19, 500))
    inlinePillWidth = Math.round(14 + 8 + 10 + sW + 4 + dW + 14)
    if (lastLineEndX + 20 + inlinePillWidth > title.x + title.w) {
      inlinePillOnTitle = false
      reservedSpecRight = inlinePillWidth + 20
    }
  }
  const effectiveSpecW = Math.max(120, spec.w - reservedSpecRight)

  // 左侧规格与可选售价
  const specText =
    model.spec ||
    (model.placeholders === false ? '' : priceText ? '请输入规格' : '请输入售价 / 规格')
  const specFontPx = priceText && priceLayout === 'stacked' ? 24 : METRICS.specFont
  const specFontSpec = mono(specFontPx, 500)
  const priceFontSpec = mono(priceLayout === 'stacked' ? 28 : 26, 700)
  const drawSpecLine = (text: string, x: number, maxW: number): number => {
    if (!text) return x
    const label = ellipsize(ctx, text, specFontSpec, maxW)
    ctx.save()
    ctx.font = specFontSpec
    ctx.fillStyle = pal.textLabel
    if (!model.spec) ctx.globalAlpha = 0.55
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.letterSpacing = '0.4px'
    ctx.fillText(label, x, spec.top + spec.height / 2 + 2)
    ctx.restore()
    return x + measureText(ctx, label, specFontSpec)
  }

  const bridgeRight = rating.x - 16 - 24
  const bridgeValFont = mono(30, 700)
  const bridgeLblFont = mono(16, 500)
  const bridgeValW = priceText ? measureText(ctx, priceText, bridgeValFont) : 0
  const bridgeLblW = priceText ? measureText(ctx, '参考价', bridgeLblFont) : 0
  const usePriceBridge =
    style === 'compact-price-bridge' &&
    Boolean(priceText) &&
    leftInkRight + 28 <= bridgeRight - Math.max(bridgeValW, bridgeLblW)

  if (usePriceBridge && priceText) {
    leftInkRight = Math.max(leftInkRight, drawSpecLine(specText, spec.x, bridgeRight - Math.max(bridgeValW, bridgeLblW) - spec.x - 24))
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = bridgeLblFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.72
    ctx.fillText('参考价', bridgeRight, title.top + 32)
    ctx.textBaseline = 'middle'
    ctx.font = bridgeValFont
    ctx.fillStyle = pal.textPrimary
    ctx.globalAlpha = 1
    ctx.fillText(priceText, bridgeRight, spec.top + spec.height / 2 + 2)
    ctx.restore()
    leftInkRight = Math.max(leftInkRight, bridgeRight)
  } else if (priceText && priceLayout === 'split-right') {
    const priceW = measureText(ctx, priceText, priceFontSpec)
    const priceY = spec.top + spec.height / 2 + 2
    ctx.save()
    ctx.font = priceFontSpec
    ctx.fillStyle = pal.textPrimary
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillText(priceText, spec.x + effectiveSpecW, priceY)
    ctx.restore()
    drawSpecLine(specText, spec.x, Math.max(80, effectiveSpecW - priceW - 24))
    leftInkRight = Math.max(leftInkRight, spec.x + effectiveSpecW)
  } else if (priceText && priceLayout === 'prefix-inline') {
    const maxPriceW = specText ? Math.round(effectiveSpecW * 0.55) : effectiveSpecW
    const priceLabel = ellipsize(ctx, priceText, priceFontSpec, maxPriceW)
    const priceW = measureText(ctx, priceLabel, priceFontSpec)
    const sepW = measureText(ctx, '·', specFontSpec)
    const cy = spec.top + spec.height / 2 + 2
    ctx.save()
    ctx.font = priceFontSpec
    ctx.fillStyle = pal.textPrimary
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(priceLabel, spec.x, cy)
    if (specText) {
      ctx.font = specFontSpec
      ctx.fillStyle = pal.textLabel
      ctx.globalAlpha = 0.55
      ctx.fillText('·', spec.x + priceW + 10, cy)
    }
    ctx.restore()
    const nextX = spec.x + priceW + 20 + sepW
    leftInkRight = Math.max(
      leftInkRight,
      spec.x + priceW,
      drawSpecLine(specText, nextX, Math.max(80, effectiveSpecW - (priceW + 20 + sepW))),
    )
  } else {
    leftInkRight = Math.max(leftInkRight, drawSpecLine(specText, spec.x, effectiveSpecW))
    if (priceText && priceLayout === 'stacked' && price) {
      const label = ellipsize(ctx, priceText, priceFontSpec, price.w)
      ctx.save()
      ctx.font = priceFontSpec
      ctx.fillStyle = pal.textPrimary
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, price.x, price.top + price.height / 2 + 2)
      ctx.restore()
      leftInkRight = Math.max(leftInkRight, price.x + measureText(ctx, label, priceFontSpec))
    }
  }

  // 封面悬浮玻璃铭牌样式：在封面右下角绘制悬浮得分铭牌，标题/规格区独占整行全宽
  if (model.scoreStyle === 'cover-overlay') {
    const cov = layout.cover
    const bw = 256
    const bh = 96
    const bx = cov.x + cov.w - bw - 24
    const by = cov.y + cov.h - bh - 24
    const hasScore = model.stars > 0
    const textAlpha = !hasScore && model.placeholders !== false ? 0.55 : 1

    ctx.save()
    ctx.shadowColor = 'rgba(0, 0, 0, 0.28)'
    ctx.shadowBlur = 18
    ctx.shadowOffsetY = 6
    ctx.fillStyle = 'rgba(16, 18, 22, 0.78)'
    roundRect(ctx, bx, by, bw, bh, 16)
    ctx.fill()
    ctx.restore()

    ctx.save()
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
    ctx.lineWidth = 1.5
    roundRect(ctx, bx, by, bw, bh, 16)
    ctx.stroke()
    ctx.restore()

    drawSteppedEqBars(ctx, bx + 20, by + 72, model.stars, pal, {
      barW: 8,
      barGap: 5,
      maxH: 48,
      stepFactors: [0.42, 0.56, 0.7, 0.85, 1],
      trackColor: 'rgba(255, 255, 255, 0.24)',
    })

    const denomFont = mono(22, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    const baseY = by + 72
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = 'rgba(250, 248, 245, 0.68)'
    ctx.fillText('/5', bx + bw - 18, baseY)
    ctx.restore()

    const digitCol = hasScore ? '#FAF8F5' : 'rgba(250, 248, 245, 0.68)'
    const dotCol = hasScore ? pal.accent : 'rgba(250, 248, 245, 0.68)'
    drawSplitScoreText(
      ctx,
      rating.score,
      bx + bw - 18 - denomW - 8,
      baseY,
      68,
      46,
      digitCol,
      dotCol,
      digitCol,
      textAlpha,
    )
    return
  }

  if (isFullWidthHeaderStyle(style)) {
    drawStructuralScore(ctx, layout, model, pal, {
      style,
      lastLineEndX,
      lastLineCy,
      inlinePillOnTitle,
      inlinePillWidth,
    })
    return
  }

  if (style === 'grid-stack' || style === 'grid-stack-div' || style === 'grid-span') {
    drawGridScore(ctx, layout, model, pal, { titleFontSpec, specFontSpec, lh, leftInkRight, style })
    return
  }

  // 中缝垂直分隔线 & 评分落点
  const fractionVariant = fractionVariantForStyle(style)
  const fracMetrics = FRACTION_METRICS[fractionVariant]
  const fractionW =
    splitScoreWidth(ctx, rating.score, fracMetrics.intSize, fracMetrics.decSize, 0.08) +
    fracMetrics.scoreOffset
  const rightEdge = rating.x + rating.w

  let lockupRight = rightEdge
  let dividerX: number | null = rating.x - 16

  if (style === 'compact-nodivider' || style === 'compact-large-nodiv') {
    dividerX = null
  } else if (style === 'compact-follow') {
    const minDivX = Math.min(rating.x - 16, Math.round(leftInkRight + 32))
    lockupRight = Math.min(rightEdge, Math.round(minDivX + 24 + fractionW))
    dividerX = Math.round(lockupRight - fractionW - 24)
  } else if (style === 'compact-balanced' || style === 'compact-balanced-tight') {
    const ratingInkLeft = rightEdge - fractionW
    const midX = Math.round((leftInkRight + ratingInkLeft) / 2)
    dividerX = Math.max(Math.round(leftInkRight + 24), Math.min(Math.round(ratingInkLeft - 24), midX))
  }

  if (dividerX !== null) {
    const headerBottom = Math.max(
      spec.top + spec.height,
      price ? price.top + price.height : 0,
      rating.top + rating.height,
    )
    const fullH = Math.max(48, headerBottom - rating.top - 12)
    const divH = style === 'compact-balanced-tight' ? Math.min(56, fullH) : fullH
    const divY =
      style === 'compact-balanced-tight'
        ? rating.top + Math.round((Math.max(headerBottom - rating.top, divH) - divH) / 2)
        : rating.top + 8
    ctx.save()
    ctx.fillStyle = pal.hairline
    ctx.fillRect(dividerX, divY, 1.5, divH)
    ctx.restore()
  }

  drawRatingBlock(ctx, rating, model, pal, priceText, priceLayout, lockupRight)
}

function drawStructuralScore(
  ctx: Ctx2D,
  layout: CardLayout,
  model: CardModel,
  pal: Palette,
  opts: {
    style: ScoreStyle
    lastLineEndX: number
    lastLineCy: number
    inlinePillOnTitle: boolean
    inlinePillWidth: number
  },
) {
  const { spec, rating } = layout.blocks
  const { style, lastLineEndX, lastLineCy, inlinePillOnTitle, inlinePillWidth } = opts
  const hasScore = model.stars > 0
  const textAlpha = !hasScore && model.placeholders !== false ? 0.55 : 1
  const inkCol = hasScore ? pal.textPrimary : pal.textLabel
  const dotCol = hasScore ? pal.accent : pal.textLabel

  if (style === 'struct-eyebrow') {
    const cy = rating.top + 15
    const x = METRICS.textInset
    drawSteppedEqBars(ctx, x, cy + 9, model.stars, pal, {
      barW: 5,
      barGap: 3.5,
      maxH: 20,
      stepFactors: [0.45, 0.58, 0.72, 0.86, 1],
    })
    const scoreX = x + (5 * 5 + 4 * 3.5) + 12
    ctx.save()
    ctx.font = font(28, 700)
    ctx.fillStyle = hasScore ? pal.accent : pal.textLabel
    ctx.globalAlpha = textAlpha
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText(rating.score, scoreX, cy + 10)
    const sW = ctx.measureText(rating.score).width
    ctx.font = mono(20, 500)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.68
    ctx.fillText('/ 5', scoreX + sW + 6, cy + 9)
    ctx.restore()
    return
  }

  if (style === 'struct-spec-right') {
    const right = spec.x + spec.w
    const cy = spec.top + spec.height / 2 + 2
    const barBottom = cy + 9
    const denomFont = mono(20, 500)
    const denomW = measureText(ctx, '/ 5', denomFont)

    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.65
    ctx.fillText('/ 5', right, barBottom)

    ctx.font = mono(28, 700)
    ctx.letterSpacing = '-0.5px'
    ctx.fillStyle = hasScore ? pal.accent : pal.textLabel
    ctx.globalAlpha = textAlpha
    ctx.fillText(rating.score, right - denomW - 5, barBottom)
    const sW = ctx.measureText(rating.score).width
    ctx.restore()

    const eqW = 5 * 5.5 + 4 * 3.5
    drawSteppedEqBars(ctx, right - denomW - 5 - sW - 10 - eqW, barBottom, model.stars, pal, {
      barW: 5.5,
      barGap: 3.5,
      maxH: 21,
      stepFactors: [0.45, 0.58, 0.72, 0.86, 1],
    })
    return
  }

  if (style === 'struct-inline-title') {
    const pillH = 46
    const padX = 14
    const dotR = 4
    const innerGap = 4
    const bx = inlinePillOnTitle ? Math.round(lastLineEndX + 20) : Math.round(spec.x + spec.w - inlinePillWidth)
    const by = inlinePillOnTitle
      ? Math.round(lastLineCy - pillH / 2 + 1)
      : Math.round(spec.top + spec.height / 2 + 2 - pillH / 2)

    ctx.save()
    ctx.fillStyle = pal.pillBg
    roundRect(ctx, bx, by, inlinePillWidth, pillH, 10)
    ctx.fill()
    ctx.strokeStyle = pal.divider
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(bx + padX + dotR, by + pillH / 2, dotR, 0, Math.PI * 2)
    ctx.fillStyle = hasScore ? pal.accent : pal.divider
    ctx.fill()

    const denomFont = mono(19, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.68
    ctx.fillText('/5', bx + inlinePillWidth - padX, by + 33)
    ctx.restore()

    drawSansScore(
      ctx,
      rating.score,
      bx + inlinePillWidth - padX - denomW - innerGap,
      by + 33,
      30,
      inkCol,
      dotCol,
      textAlpha,
    )
    return
  }

  if (style === 'struct-score-band') {
    const bx = rating.x
    const by = rating.top
    const bw = rating.w
    const bh = rating.height
    const cy = by + bh / 2

    ctx.save()
    ctx.fillStyle = pal.pillBg
    roundRect(ctx, bx, by, bw, bh, 12)
    ctx.fill()
    ctx.strokeStyle = pal.hairline
    ctx.lineWidth = 1.5
    ctx.stroke()

    const lblFont = mono(16, 600)
    ctx.font = lblFont
    ctx.letterSpacing = '2px'
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.65
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText('SCORE', bx + 24, cy + 1)
    const lblW = ctx.measureText('SCORE').width
    ctx.restore()

    const scoreW = sansScoreWidth(ctx, rating.score, 46)
    const scoreRight = bx + 24 + lblW + 20 + scoreW
    drawSansScore(ctx, rating.score, scoreRight, cy + 16, 46, inkCol, dotCol, textAlpha)

    ctx.save()
    ctx.font = mono(22, 500)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.65
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('/ 5.0', scoreRight + 8, cy + 15)
    ctx.restore()

    const segW = 80
    const segGap = 10
    const totalW = 5 * segW + 4 * segGap
    const startX = bx + bw - 24 - totalW
    const barBottom = cy + 13
    const heights = [10, 14, 18, 22, 26]
    for (let i = 0; i < 5; i++) {
      const segH = heights[i]
      const sx = startX + i * (segW + segGap)
      const sy = barBottom - segH
      const fill = Math.max(0, Math.min(1, model.stars - i))
      ctx.save()
      ctx.fillStyle = pal.divider
      roundRect(ctx, sx, sy, segW, segH, 5)
      ctx.fill()
      if (fill > 0.02) {
        ctx.clip()
        ctx.fillStyle = pal.accent
        ctx.fillRect(sx, sy, segW * fill, segH)
      }
      ctx.restore()
    }
    return
  }

  const drawEqInkScoreRow = (
    startX: number,
    baseY: number,
    eqMaxH: number,
    scoreSize: number,
    denomSize: number,
  ) => {
    const eqW = 60
    drawSteppedEqBars(ctx, startX, baseY, model.stars, pal, {
      barW: 8,
      barGap: 5,
      maxH: eqMaxH,
      stepFactors: [0.42, 0.56, 0.7, 0.85, 1],
    })
    const sW = sansScoreWidth(ctx, rating.score, scoreSize)
    const scoreRight = startX + eqW + 14 + sW
    drawSansScore(ctx, rating.score, scoreRight, baseY, scoreSize, inkCol, dotCol, textAlpha)

    ctx.save()
    ctx.font = mono(denomSize, 500)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.62
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('/ 5', scoreRight + 8, baseY - 1)
    ctx.restore()
  }

  if (style === 'current' || style === 'struct-1a-ink') {
    const top = rating.top
    drawEqInkScoreRow(rating.x, top + 46, 38, 52, 23)
    ctx.save()
    ctx.fillStyle = pal.hairline
    ctx.fillRect(rating.x, top + 68, rating.w, 1)
    ctx.restore()
    return
  }

  if (style === 'struct-1a-order') {
    drawEqInkScoreRow(rating.x, rating.top + 44, 36, 50, 22)
    return
  }

  if (style === 'struct-1a-capsule') {
    const bx = rating.x
    const by = rating.top
    const pillH = 64
    const padLeft = 20
    const padRight = 22
    const eqW = 60
    const baseY = by + 49
    const sW = sansScoreWidth(ctx, rating.score, 46)
    const denomFont = mono(22, 500)
    const dW = measureText(ctx, '/ 5', denomFont)
    const pillW = Math.round(padLeft + eqW + 14 + sW + 8 + dW + padRight)

    ctx.save()
    ctx.fillStyle = pal.pillBg
    roundRect(ctx, bx, by, pillW, pillH, 14)
    ctx.fill()
    ctx.strokeStyle = pal.divider
    ctx.lineWidth = 1.5
    ctx.globalAlpha = 0.7
    ctx.stroke()
    ctx.restore()

    drawEqInkScoreRow(bx + padLeft, baseY, 36, 46, 22)
    return
  }

  if (style === 'struct-eyebrow-bold') {
    const top = rating.top
    const bottomY = top + 58
    const x = rating.x
    const eqW = 74
    drawSteppedEqBars(ctx, x, bottomY, model.stars, pal, {
      barW: 10,
      barGap: 6,
      maxH: 48,
      stepFactors: [0.42, 0.56, 0.7, 0.85, 1],
    })
    const scoreCol = hasScore ? pal.accent : pal.textLabel
    const sW = sansScoreWidth(ctx, rating.score, 64)
    const scoreRight = x + eqW + 16 + sW
    drawSansScore(ctx, rating.score, scoreRight, bottomY, 64, scoreCol, scoreCol, textAlpha)

    const denomFont = mono(28, 600)
    ctx.save()
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.75
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('/ 5', scoreRight + 10, bottomY - 2)
    ctx.restore()
    return
  }

  if (style === 'struct-eyebrow-pill') {
    const top = rating.top
    const pillH = 50
    const x = rating.x
    const right = rating.x + rating.w
    const sW = sansScoreWidth(ctx, rating.score, 32)
    const denomFont = mono(20, 600)
    const dW = measureText(ctx, '/ 5', denomFont)
    const padX = 18
    const gap = 6
    const pillW = Math.round(padX * 2 + sW + gap + dW)

    ctx.save()
    ctx.fillStyle = hasScore ? pal.accent : pal.divider
    roundRect(ctx, x, top, pillW, pillH, 10)
    ctx.fill()
    ctx.restore()

    const baseY = top + 36
    const txtCol = '#FAF8F5'
    drawSansScore(ctx, rating.score, x + padX + sW, baseY, 32, txtCol, txtCol, textAlpha)

    ctx.save()
    ctx.font = denomFont
    ctx.fillStyle = 'rgba(250, 248, 245, 0.82)'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('/ 5', x + padX + sW + gap, baseY - 1)
    ctx.restore()

    const eqStartX = x + pillW + 16
    drawSteppedEqBars(ctx, eqStartX, top + 40, model.stars, pal, {
      barW: 7,
      barGap: 4.5,
      maxH: 30,
      stepFactors: [0.42, 0.56, 0.7, 0.85, 1],
    })

    const lineStartX = eqStartX + 53 + 20
    if (lineStartX < right - 24) {
      ctx.save()
      ctx.fillStyle = pal.hairline
      ctx.fillRect(lineStartX, top + 25, right - lineStartX, 1.5)
      ctx.restore()
    }
    return
  }

  if (style === 'struct-band-open') {
    const bx = rating.x
    const by = rating.top
    const bw = rating.w
    const bh = rating.height

    ctx.save()
    ctx.fillStyle = pal.divider
    ctx.fillRect(bx, by, bw, 1.5)
    ctx.fillRect(bx, by + bh - 1.5, bw, 1.5)

    ctx.font = font(18, 600)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.72
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('综合评分', bx, by + 30)
    ctx.restore()

    const baseY = by + 94
    const sW = sansScoreWidth(ctx, rating.score, 62)
    drawSansScore(ctx, rating.score, bx + sW, baseY, 62, inkCol, dotCol, textAlpha)

    ctx.save()
    ctx.font = mono(26, 500)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.68
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('/ 5.0', bx + sW + 10, by + 93)
    ctx.restore()

    const count = 25
    const barW = 14
    const barGap = 14
    const totalW = count * barW + (count - 1) * barGap
    const startX = bx + bw - totalW
    const barBottom = by + 94
    const level = Math.max(0, Math.min(5, model.stars)) * 5

    for (let i = 0; i < count; i++) {
      const t = i / (count - 1)
      const barH = Math.round(24 + t * 28)
      const barX = startX + i * (barW + barGap)
      const barY = barBottom - barH
      const fill = Math.max(0, Math.min(1, level - i))
      ctx.save()
      ctx.fillStyle = pal.divider
      roundRect(ctx, barX, barY, barW, barH, barW / 2)
      ctx.fill()
      if (fill > 0.02) {
        ctx.clip()
        const fillH = Math.round(barH * fill)
        ctx.fillStyle = pal.accent
        ctx.fillRect(barX, barBottom - fillH, barW, fillH)
      }
      ctx.restore()

      if ((i + 1) % 5 === 0) {
        ctx.save()
        ctx.font = mono(14, 600)
        ctx.fillStyle = pal.textLabel
        ctx.globalAlpha = 0.55
        ctx.textAlign = 'center'
        ctx.textBaseline = 'alphabetic'
        ctx.fillText(String((i + 1) / 5), barX + barW / 2, by + 30)
        ctx.restore()
      }
    }
    return
  }

  if (style === 'struct-band-centered') {
    const bx = rating.x
    const by = rating.top
    const bw = rating.w
    const bh = rating.height

    ctx.save()
    ctx.fillStyle = pal.hairline
    ctx.fillRect(bx, by, bw, 1.5)
    ctx.fillRect(bx, by + bh - 1.5, bw, 1.5)
    ctx.restore()

    const eqW = 102
    const divGap = 49.5
    const sW = sansScoreWidth(ctx, rating.score, 66)
    const denomFont = mono(26, 500)
    const dW = measureText(ctx, '/ 5.0', denomFont)
    const groupW = eqW + divGap + sW + 8 + dW
    const startX = Math.round(bx + (bw - groupW) / 2)
    const baseY = by + 82

    drawSteppedEqBars(ctx, startX, baseY - 2, model.stars, pal, {
      barW: 14,
      barGap: 8,
      maxH: 56,
      stepFactors: [0.4, 0.55, 0.7, 0.85, 1],
    })

    ctx.save()
    ctx.fillStyle = pal.divider
    ctx.fillRect(startX + eqW + 24, by + Math.round((bh - 56) / 2), 1.5, 56)
    ctx.restore()

    const scoreRight = startX + eqW + divGap + sW
    drawSansScore(ctx, rating.score, scoreRight, baseY, 66, inkCol, dotCol, textAlpha)

    ctx.save()
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.7
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('/ 5.0', scoreRight + 8, baseY - 1)
    ctx.restore()
  }
}

function measureSansParts(ctx: Ctx2D, score: string, size: number) {
  const f = font(size, 700)
  ctx.save()
  ctx.font = f
  ctx.textBaseline = 'alphabetic'
  ctx.letterSpacing = '-1px'
  const dotIdx = score.indexOf('.')
  if (dotIdx === -1) {
    const fullW = ctx.measureText(score).width
    ctx.restore()
    return { f, dotIdx, intPart: score, decPart: '', intW: fullW, dotW: 0, decW: 0, totalW: fullW }
  }
  const intPart = score.slice(0, dotIdx)
  const decPart = score.slice(dotIdx + 1)
  const decW = ctx.measureText(decPart).width
  const dotW = ctx.measureText('.').width
  const intW = ctx.measureText(intPart).width
  ctx.restore()
  return { f, dotIdx, intPart, decPart, intW, dotW, decW, totalW: intW + dotW + decW }
}

function sansScoreWidth(ctx: Ctx2D, score: string, size: number): number {
  return measureSansParts(ctx, score, size).totalW
}

function drawSansScore(
  ctx: Ctx2D,
  score: string,
  rightX: number,
  baseY: number,
  size: number,
  inkCol: string,
  dotCol: string,
  alpha = 1,
): number {
  const m = measureSansParts(ctx, score, size)
  ctx.save()
  ctx.font = m.f
  ctx.textBaseline = 'alphabetic'
  ctx.letterSpacing = '-1px'
  ctx.globalAlpha = alpha
  ctx.textAlign = 'right'
  if (m.dotIdx === -1) {
    ctx.fillStyle = inkCol
    ctx.fillText(score, rightX, baseY)
    ctx.restore()
    return m.totalW
  }
  ctx.fillStyle = inkCol
  ctx.fillText(m.decPart, rightX, baseY)
  ctx.fillStyle = dotCol
  ctx.fillText('.', rightX - m.decW, baseY)
  ctx.fillStyle = inkCol
  ctx.fillText(m.intPart, rightX - m.decW - m.dotW, baseY)
  ctx.restore()
  return m.totalW
}

function drawGridScore(
  ctx: Ctx2D,
  layout: CardLayout,
  model: CardModel,
  pal: Palette,
  opts: {
    titleFontSpec: string
    specFontSpec: string
    lh: number
    leftInkRight: number
    style: 'grid-stack' | 'grid-stack-div' | 'grid-span'
  },
) {
  const { title, spec, rating } = layout.blocks
  const { titleFontSpec, specFontSpec, lh, leftInkRight, style } = opts
  const right = rating.x + rating.w
  const hasScore = model.stars > 0
  const textAlpha = !hasScore && model.placeholders !== false ? 0.55 : 1
  const inkCol = hasScore ? pal.textPrimary : pal.textLabel
  const dotCol = hasScore ? pal.accent : pal.textLabel

  const titleMid0 = title.top + lh / 2
  ctx.save()
  ctx.font = titleFontSpec
  ctx.textBaseline = 'middle'
  ctx.letterSpacing = `${METRICS.titleLetterSpacing}px`
  const mTitle = ctx.measureText(layout.titleLines[0] || '请输入标题')
  ctx.restore()
  const titleInkTop = titleMid0 - mTitle.actualBoundingBoxAscent

  const specMid = spec.top + spec.height / 2 + 2
  ctx.save()
  ctx.font = specFontSpec
  ctx.textBaseline = 'middle'
  ctx.letterSpacing = '0px'
  const mDigits = ctx.measureText('0123456789')
  ctx.restore()
  const specBaselineY = specMid + mDigits.actualBoundingBoxDescent

  ctx.save()
  ctx.font = font(100, 700)
  ctx.textBaseline = 'alphabetic'
  ctx.letterSpacing = '0px'
  const r = ctx.measureText('4').actualBoundingBoxAscent / 100
  ctx.restore()

  if (style === 'grid-span') {
    const H = specBaselineY - titleInkTop
    let size = Math.max(72, Math.min(132, Math.round(H / r)))
    const scoreBaseY = specBaselineY

    ctx.save()
    ctx.font = font(30, 600)
    ctx.letterSpacing = '0px'
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.7
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.fillText('/5', right, specBaselineY)
    const denomW = ctx.measureText('/5').width
    ctx.restore()

    const maxW = rating.w - denomW - 10
    const scoreRight = right - denomW - 10
    while (size > 72 && sansScoreWidth(ctx, rating.score, size) > maxW) {
      size -= 4
    }
    drawSansScore(ctx, rating.score, scoreRight, scoreBaseY, size, inkCol, dotCol, textAlpha)
    return
  }

  const size = 84
  const scoreBaseY = Math.round(titleInkTop + r * size)
  const scoreW = drawSansScore(ctx, rating.score, right, scoreBaseY, size, inkCol, dotCol, textAlpha)

  ctx.save()
  ctx.font = font(28, 600)
  ctx.letterSpacing = '0px'
  ctx.fillStyle = pal.textLabel
  ctx.globalAlpha = 0.7
  ctx.textAlign = 'right'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText('/ 5', right, specBaselineY)
  const denomW = ctx.measureText('/ 5').width
  ctx.restore()

  if (style === 'grid-stack-div') {
    const scoreInkLeft = right - Math.max(scoreW, denomW)
    const minDiv = leftInkRight + 28
    const maxDiv = scoreInkLeft - 28
    if (maxDiv >= minDiv) {
      const dividerX = Math.max(minDiv, Math.min(maxDiv, Math.round((leftInkRight + scoreInkLeft) / 2)))
      const divH = Math.max(24, specBaselineY - titleInkTop)
      ctx.save()
      ctx.fillStyle = pal.hairline
      ctx.fillRect(dividerX, titleInkTop, 1.5, divH)
      ctx.restore()
    }
  }
}

function splitScoreWidth(
  ctx: Ctx2D,
  score: string,
  intSize: number,
  decSize: number,
  dotPadRatio = 0.16,
): number {
  const dotIdx = score.indexOf('.')
  if (dotIdx === -1) return measureText(ctx, score, mono(intSize, 700))
  const intPart = score.slice(0, dotIdx)
  const decPart = score.slice(dotIdx + 1)
  const intW = measureText(ctx, intPart, mono(intSize, 700))
  const decW = measureText(ctx, decPart, mono(decSize, 700))
  const dotPad = Math.round(decSize * dotPadRatio)
  return intW + dotPad * 2 + decW
}

function drawSteppedEqBars(
  ctx: Ctx2D,
  startX: number,
  bottomY: number,
  stars: number,
  pal: Palette,
  opts: {
    barW: number
    barGap: number
    maxH: number
    stepFactors: number[]
    trackAlpha?: number
    trackColor?: string
  },
) {
  const { barW, barGap, maxH, stepFactors, trackAlpha = 1, trackColor } = opts
  for (let i = 0; i < stepFactors.length; i++) {
    const barH = Math.round(maxH * stepFactors[i])
    const bx = startX + i * (barW + barGap)
    const by = bottomY - barH
    const fill = Math.max(0, Math.min(1, stars - i))
    ctx.save()
    ctx.globalAlpha = trackAlpha
    ctx.fillStyle = trackColor ?? pal.divider
    roundRect(ctx, bx, by, barW, barH, barW / 2)
    ctx.fill()
    if (fill > 0.02) {
      ctx.clip()
      ctx.globalAlpha = 1
      const fillH = Math.round(barH * fill)
      ctx.fillStyle = pal.accent
      ctx.fillRect(bx, bottomY - fillH, barW, fillH)
    }
    ctx.restore()
  }
}

function drawSplitScoreText(
  ctx: Ctx2D,
  score: string,
  rightX: number,
  baseY: number,
  intSize: number,
  decSize: number,
  intColor: string,
  dotColor: string,
  decColor: string,
  alpha = 1,
  dotPadRatio = 0.16,
) {
  const dotIdx = score.indexOf('.')
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.textBaseline = 'alphabetic'
  if (dotIdx === -1) {
    ctx.textAlign = 'right'
    ctx.font = mono(intSize, 700)
    ctx.fillStyle = intColor
    ctx.letterSpacing = SCORE_LETTER_SPACING
    ctx.fillText(score, rightX, baseY)
    ctx.restore()
    return
  }

  const intPart = score.slice(0, dotIdx)
  const decPart = score.slice(dotIdx + 1)
  const decFont = mono(decSize, 700)
  const intFont = mono(intSize, 700)
  const decW = measureText(ctx, decPart, decFont)
  const dotPad = Math.round(decSize * dotPadRatio)
  const dotCx = rightX - decW - dotPad
  const intRightX = dotCx - dotPad

  ctx.textAlign = 'right'
  ctx.font = decFont
  ctx.fillStyle = decColor
  ctx.fillText(decPart, rightX, baseY)

  ctx.textAlign = 'center'
  ctx.font = decFont
  ctx.fillStyle = dotColor
  ctx.fillText('.', dotCx, baseY)

  ctx.textAlign = 'right'
  ctx.font = intFont
  ctx.fillStyle = intColor
  ctx.letterSpacing = SCORE_LETTER_SPACING
  ctx.fillText(intPart, intRightX, baseY)
  ctx.restore()
}

const FRACTION_METRICS = {
  default: {
    intSize: 112,
    decSize: 76,
    denomSize: 42,
    denomSpacing: '-2px',
    denomAlpha: 0.78,
    scoreOffset: 90,
    baseTop: 84,
    denomTop: 100,
    slashTop: 22,
    slashXBot: 84,
    slashXTop: 64,
    slashWidth: 2.2,
    slashAlpha: 0.62,
    dotX: 34,
    dotY: 46,
    dotR: 5.5,
  },
  'tight-balanced': {
    intSize: 116,
    decSize: 78,
    denomSize: 44,
    denomSpacing: '-2px',
    denomAlpha: 0.78,
    scoreOffset: 94,
    baseTop: 82,
    denomTop: 96,
    slashTop: 20,
    slashXBot: 88,
    slashXTop: 66,
    slashWidth: 2.2,
    slashAlpha: 0.62,
    dotX: 35,
    dotY: 44,
    dotR: 5.5,
  },
  harmonized: {
    intSize: 104,
    decSize: 70,
    denomSize: 38,
    denomSpacing: '-1.5px',
    denomAlpha: 0.72,
    scoreOffset: 92,
    baseTop: 84,
    denomTop: 98,
    slashTop: 24,
    slashXBot: 84,
    slashXTop: 60,
    slashWidth: 1.8,
    slashAlpha: 0.5,
    dotX: 33,
    dotY: 46,
    dotR: 5,
  },
} as const

type FractionVariant = keyof typeof FRACTION_METRICS

function fractionVariantForStyle(style: ScoreStyle): FractionVariant {
  if (style === 'compact-balanced-tight') return 'tight-balanced'
  if (style === 'compact-large-nodiv') return 'harmonized'
  return 'default'
}

function drawEditorialFractionRating(
  ctx: Ctx2D,
  rating: CardLayout['blocks']['rating'],
  topY: number,
  hasScore: boolean,
  textAlpha: number,
  pal: Palette,
  lockupRight?: number,
  variant: FractionVariant = 'default',
) {
  const right = lockupRight ?? rating.x + rating.w
  const m = FRACTION_METRICS[variant]

  const inkCol = hasScore ? pal.textPrimary : pal.textLabel
  const dotCol = hasScore ? pal.accent : pal.textLabel
  drawSplitScoreText(
    ctx,
    rating.score,
    right - m.scoreOffset,
    topY + m.baseTop,
    m.intSize,
    m.decSize,
    inkCol,
    dotCol,
    inkCol,
    textAlpha,
    0.08,
  )

  ctx.save()
  ctx.beginPath()
  ctx.moveTo(right - m.slashXBot, topY + m.denomTop)
  ctx.lineTo(right - m.slashXTop, topY + m.slashTop)
  ctx.strokeStyle = pal.textLabel
  ctx.globalAlpha = m.slashAlpha
  ctx.lineWidth = m.slashWidth
  ctx.stroke()

  ctx.textAlign = 'right'
  ctx.textBaseline = 'alphabetic'
  ctx.font = mono(m.denomSize, 600)
  ctx.letterSpacing = m.denomSpacing
  ctx.fillStyle = pal.textPrimary
  ctx.globalAlpha = m.denomAlpha
  ctx.fillText('5.0', right, topY + m.denomTop)

  ctx.beginPath()
  ctx.arc(right - m.dotX, topY + m.dotY, m.dotR, 0, Math.PI * 2)
  ctx.fillStyle = hasScore ? pal.accent : pal.divider
  ctx.globalAlpha = 1
  ctx.fill()
  ctx.restore()
}

function drawRatingBlock(
  ctx: Ctx2D,
  rating: CardLayout['blocks']['rating'],
  model: CardModel,
  pal: Palette,
  priceText: string,
  priceLayout: PriceLayout,
  lockupRight?: number,
) {
  const right = rating.x + rating.w
  const hasScore = model.stars > 0
  const style: ScoreStyle = model.scoreStyle ?? 'current'
  const underRating = Boolean(priceText && priceLayout === 'under-rating')
  const isCompactFraction = isCompactFractionStyle(style)
  const ratingContentH = underRating
    ? 172
    : style === 'eyebrow-panel'
      ? 134
      : style === 'compact-balanced-tight'
        ? 96
        : isCompactFraction
          ? 104
          : 132
  const ratingOffsetY = Math.max(0, Math.round((rating.height - ratingContentH) / 2))
  const textAlpha = !hasScore && model.placeholders !== false ? 0.55 : 1

  const topY = rating.top + ratingOffsetY

  if (isCompactFraction) {
    drawEditorialFractionRating(
      ctx,
      rating,
      topY,
      hasScore,
      textAlpha,
      pal,
      lockupRight,
      fractionVariantForStyle(style),
    )
  } else if (style === 'eq-left' || style === 'eq-left-ink') {
    const baseY = topY + 106
    const denomFont = mono(26, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.62
    ctx.fillText('/5', right, baseY)
    ctx.restore()

    const digitCol = style === 'eq-left-ink'
      ? (hasScore ? pal.textPrimary : pal.textLabel)
      : (hasScore ? pal.accent : pal.textLabel)
    const dotCol = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(
      ctx,
      rating.score,
      right - denomW - 10,
      baseY,
      112,
      76,
      digitCol,
      dotCol,
      digitCol,
      textAlpha,
    )

    drawSteppedEqBars(ctx, rating.x + 12, baseY - 2, model.stars, pal, {
      barW: 12,
      barGap: 6,
      maxH: 78,
      stepFactors: [0.4, 0.55, 0.7, 0.85, 1],
    })
  } else if (style === 'stepped-bar') {
    const baseY = topY + 90
    const denomFont = mono(28, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.6
    ctx.fillText('/5', right, baseY)
    ctx.restore()

    const scoreColor = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(
      ctx,
      rating.score,
      right - denomW - 10,
      baseY,
      122,
      82,
      scoreColor,
      scoreColor,
      scoreColor,
      textAlpha,
    )

    const { count, width: segW, gap: segGap } = RATING_BARS
    const heights = [8, 12, 16, 20, 25]
    const barBottom = topY + 130
    for (let i = 0; i < count; i++) {
      const segH = heights[i] ?? 16
      const sx = rating.barsX + i * (segW + segGap)
      const sy = barBottom - segH
      const fill = Math.max(0, Math.min(1, model.stars - i))
      ctx.save()
      ctx.fillStyle = pal.divider
      roundRect(ctx, sx, sy, segW, segH, 4)
      ctx.fill()
      if (fill > 0.02) {
        ctx.clip()
        ctx.fillStyle = pal.accent
        ctx.fillRect(sx, sy, segW * fill, segH)
      }
      ctx.restore()
    }
  } else if (style === 'tuner-scale') {
    const baseY = topY + 84
    const denomFont = mono(26, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = mono(14, 600)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.52
    ctx.letterSpacing = '2px'
    ctx.fillText('SCORE', right, topY + 26)
    ctx.letterSpacing = '0px'
    ctx.font = denomFont
    ctx.globalAlpha = 0.62
    ctx.fillText('/5', right, baseY)
    ctx.restore()

    const inkCol = hasScore ? pal.textPrimary : pal.textLabel
    const dotCol = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(
      ctx,
      rating.score,
      right - Math.max(denomW, 56) - 10,
      baseY,
      118,
      80,
      inkCol,
      dotCol,
      inkCol,
      textAlpha,
    )

    const trackW = 304
    const trackX = right - trackW
    const trackY = topY + 110
    const ratio = Math.max(0, Math.min(1, model.stars / 5))
    const markerX = trackX + trackW * ratio

    ctx.save()
    ctx.fillStyle = pal.divider
    ctx.fillRect(trackX, trackY - 1, trackW, 2)

    for (let i = 0; i <= 10; i++) {
      const tx = trackX + (trackW * i) / 10
      const major = i % 2 === 0
      const th = major ? 12 : 6
      const tw = major ? 1.5 : 1
      ctx.save()
      ctx.fillStyle = major ? pal.textLabel : pal.divider
      ctx.globalAlpha = major ? 0.45 : 0.9
      ctx.fillRect(tx - tw / 2, trackY - th / 2, tw, th)
      ctx.restore()
    }

    if (hasScore && ratio > 0.005) {
      ctx.save()
      ctx.fillStyle = pal.textPrimary
      ctx.globalAlpha = 0.85
      ctx.fillRect(trackX, trackY - 1.5, trackW * ratio, 3)
      ctx.restore()
    }

    ctx.beginPath()
    ctx.arc(markerX, trackY, 9.5, 0, Math.PI * 2)
    ctx.fillStyle = pal.bg
    ctx.fill()

    if (hasScore) {
      ctx.beginPath()
      ctx.arc(markerX, trackY, 6.5, 0, Math.PI * 2)
      ctx.fillStyle = pal.accent
      ctx.fill()
    } else {
      ctx.beginPath()
      ctx.arc(markerX, trackY, 5.5, 0, Math.PI * 2)
      ctx.strokeStyle = pal.textLabel
      ctx.lineWidth = 2
      ctx.stroke()
    }

    ctx.textBaseline = 'alphabetic'
    ctx.font = mono(14, 500)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.55
    ctx.textAlign = 'left'
    ctx.fillText('0', trackX, topY + 130)
    ctx.textAlign = 'right'
    ctx.fillText('5', right, topY + 130)
    ctx.restore()
  } else if (style === 'audio-plaque') {
    const px = rating.x + 8
    const py = topY
    const pw = rating.w - 8
    const ph = 132

    ctx.save()
    ctx.fillStyle = pal.pillBg
    roundRect(ctx, px, py, pw, ph, 16)
    ctx.fill()
    ctx.strokeStyle = pal.divider
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.font = mono(15, 600)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.62
    ctx.letterSpacing = '2.2px'
    ctx.fillText('SCORE', px + 20, py + 30)
    ctx.restore()

    ctx.save()
    ctx.beginPath()
    ctx.arc(px + pw - 22, py + 24, 5.5, 0, Math.PI * 2)
    ctx.fillStyle = hasScore ? pal.accent : pal.divider
    ctx.fill()
    ctx.restore()

    const baseY = py + 108
    const scoreW = splitScoreWidth(ctx, rating.score, 96, 64)
    const inkCol = hasScore ? pal.textPrimary : pal.textLabel
    const dotCol = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(
      ctx,
      rating.score,
      px + 20 + scoreW,
      baseY,
      96,
      64,
      inkCol,
      dotCol,
      inkCol,
      textAlpha,
    )

    ctx.save()
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.font = mono(24, 500)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.6
    ctx.fillText('/5', px + 20 + scoreW + 8, baseY)
    ctx.restore()

    drawSteppedEqBars(ctx, px + pw - 20 - 79, py + 108, model.stars, pal, {
      barW: 11,
      barGap: 6,
      maxH: 54,
      stepFactors: [0.42, 0.56, 0.7, 0.85, 1],
    })
  } else if (style === 'gain-dial') {
    const cx = rating.x + 62
    const cy = topY + 68
    const arcR = 46
    const knobR = 26
    const startA = (150 * Math.PI) / 180
    const sweep = (240 * Math.PI) / 180
    const ratio = Math.max(0, Math.min(1, model.stars / 5))
    const activeA = startA + sweep * ratio

    for (let i = 0; i <= 5; i++) {
      const a = startA + (sweep * i) / 5
      const r1 = arcR + 7
      const r2 = arcR + 12
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1)
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2)
      ctx.strokeStyle = hasScore && i / 5 <= ratio + 0.01 ? pal.textPrimary : pal.divider
      ctx.globalAlpha = hasScore && i / 5 <= ratio + 0.01 ? 0.55 : 1
      ctx.lineWidth = 1.5
      ctx.stroke()
      ctx.restore()
    }

    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, arcR, startA, startA + sweep, false)
    ctx.strokeStyle = pal.divider
    ctx.lineWidth = 7
    ctx.lineCap = 'round'
    ctx.stroke()

    if (hasScore && ratio > 0.005) {
      ctx.beginPath()
      ctx.arc(cx, cy, arcR, startA, activeA, false)
      ctx.strokeStyle = pal.accent
      ctx.lineWidth = 7
      ctx.lineCap = 'round'
      ctx.stroke()
    }

    ctx.beginPath()
    ctx.arc(cx, cy, knobR, 0, Math.PI * 2)
    ctx.fillStyle = pal.pillBg
    ctx.fill()
    ctx.strokeStyle = pal.divider
    ctx.lineWidth = 1.5
    ctx.stroke()

    const indA = hasScore ? activeA : startA
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(indA) * 10, cy + Math.sin(indA) * 10)
    ctx.lineTo(cx + Math.cos(indA) * (knobR - 4), cy + Math.sin(indA) * (knobR - 4))
    ctx.strokeStyle = hasScore ? pal.accent : pal.textLabel
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    ctx.stroke()
    ctx.restore()

    const baseY = topY + 104
    const denomFont = mono(26, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.62
    ctx.fillText('/5', right, baseY)
    ctx.restore()

    const inkCol = hasScore ? pal.textPrimary : pal.textLabel
    const dotCol = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(ctx, rating.score, right - denomW - 10, baseY, 108, 72, inkCol, dotCol, inkCol, textAlpha)
  } else if (style === 'vu-needle') {
    const px = rating.x + 8
    const py = topY
    const pw = rating.w - 8
    const ph = 132

    ctx.save()
    ctx.fillStyle = pal.pillBg
    roundRect(ctx, px, py, pw, ph, 14)
    ctx.fill()
    ctx.strokeStyle = pal.divider
    ctx.lineWidth = 1.5
    ctx.stroke()

    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    ctx.font = mono(14, 600)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.6
    ctx.letterSpacing = '1.5px'
    ctx.fillText('VU · /5', px + 18, py + 28)
    ctx.restore()

    const scoreBaseY = py + 106
    const scoreW = splitScoreWidth(ctx, rating.score, 78, 54)
    const inkCol = hasScore ? pal.textPrimary : pal.textLabel
    const dotCol = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(ctx, rating.score, px + 18 + scoreW, scoreBaseY, 78, 54, inkCol, dotCol, inkCol, textAlpha)

    ctx.save()
    roundRect(ctx, px, py, pw, ph, 14)
    ctx.clip()

    const cx = px + 220
    const cy = py + 150
    const arcR = 110
    const startA = (-132 * Math.PI) / 180
    const sweep = (84 * Math.PI) / 180
    const peakA = startA + sweep * 0.8
    const endA = startA + sweep
    const ratio = Math.max(0, Math.min(1, model.stars / 5))

    ctx.beginPath()
    ctx.arc(cx, cy, arcR, startA, peakA, false)
    ctx.strokeStyle = pal.textLabel
    ctx.globalAlpha = 0.45
    ctx.lineWidth = 2
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(cx, cy, arcR, peakA, endA, false)
    ctx.strokeStyle = pal.accent
    ctx.globalAlpha = 1
    ctx.lineWidth = 3.5
    ctx.stroke()

    for (let i = 0; i <= 10; i++) {
      const a = startA + (sweep * i) / 10
      const major = i % 2 === 0
      const isPeak = i >= 8
      const r1 = arcR - (major ? 7 : 4)
      const r2 = arcR + (major ? 5 : 2)
      ctx.save()
      ctx.beginPath()
      ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1)
      ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2)
      ctx.strokeStyle = isPeak ? pal.accent : pal.textLabel
      ctx.globalAlpha = isPeak ? 0.95 : major ? 0.65 : 0.35
      ctx.lineWidth = major ? 1.8 : 1
      ctx.stroke()
      ctx.restore()
    }

    const labelPoints: [number, string][] = [
      [0, '0'],
      [0.4, '2'],
      [0.8, '4'],
      [1, '5'],
    ]
    ctx.save()
    ctx.font = mono(12, 600)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const [frac, txt] of labelPoints) {
      const a = startA + sweep * frac
      ctx.fillStyle = frac >= 0.8 ? pal.accent : pal.textLabel
      ctx.globalAlpha = frac >= 0.8 ? 0.95 : 0.65
      ctx.fillText(txt, cx + Math.cos(a) * (arcR + 15), cy + Math.sin(a) * (arcR + 15))
    }
    ctx.restore()

    const needleA = hasScore ? startA + sweep * ratio : startA
    ctx.beginPath()
    ctx.moveTo(cx, cy)
    ctx.lineTo(cx + Math.cos(needleA) * (arcR + 4), cy + Math.sin(needleA) * (arcR + 4))
    ctx.strokeStyle = hasScore ? pal.accent : pal.textLabel
    ctx.lineWidth = 2.6
    ctx.lineCap = 'round'
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(cx, py + ph, 14, 0, Math.PI * 2)
    ctx.fillStyle = pal.divider
    ctx.fill()
    ctx.restore()
  } else if (style === 'hires-stamp') {
    const px = rating.x + 12
    const py = topY + 2
    const pw = 324
    const ph = 128
    const stripW = 52

    ctx.save()
    roundRect(ctx, px, py, pw, ph, 8)
    ctx.clip()

    ctx.fillStyle = pal.textPrimary
    ctx.fillRect(px, py, stripW, ph)

    ctx.beginPath()
    ctx.arc(px + stripW / 2, py + 22, 4, 0, Math.PI * 2)
    ctx.fillStyle = hasScore ? pal.accent : pal.divider
    ctx.fill()

    ctx.save()
    ctx.translate(px + stripW / 2, py + 76)
    ctx.rotate(-Math.PI / 2)
    ctx.font = mono(14, 700)
    ctx.fillStyle = pal.bg
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.letterSpacing = '2.4px'
    ctx.fillText('SCORE', 0, 0)
    ctx.restore()

    const rx = px + stripW
    const rw = pw - stripW
    const scoreW = splitScoreWidth(ctx, rating.score, 88, 60)
    const scoreRight = rx + rw / 2 + scoreW / 2
    const scoreColor = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(ctx, rating.score, scoreRight, py + 80, 88, 60, scoreColor, scoreColor, scoreColor, textAlpha)

    ctx.fillStyle = pal.divider
    ctx.fillRect(rx, py + 94, rw, 1)

    const blkW = 24
    const blkH = 8
    const blkGap = 5
    for (let i = 0; i < 5; i++) {
      const bx = rx + 18 + i * (blkW + blkGap)
      const by = py + 107
      const fill = Math.max(0, Math.min(1, model.stars - i))
      ctx.save()
      ctx.fillStyle = pal.divider
      roundRect(ctx, bx, by, blkW, blkH, 2)
      ctx.fill()
      if (fill > 0.02) {
        ctx.clip()
        ctx.fillStyle = pal.accent
        ctx.fillRect(bx, by, blkW * fill, blkH)
      }
      ctx.restore()
    }

    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = mono(16, 600)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.72
    ctx.fillText('/ 5.0', px + pw - 16, py + 117)
    ctx.restore()

    ctx.save()
    ctx.strokeStyle = pal.textPrimary
    ctx.globalAlpha = 0.78
    ctx.lineWidth = 1.8
    roundRect(ctx, px, py, pw, ph, 8)
    ctx.stroke()
    ctx.restore()
  } else if (style === 'waveform') {
    const baseY = topY + 84
    const denomFont = mono(26, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.6
    ctx.fillText('/5', right, baseY)
    ctx.restore()

    const scoreColor = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(ctx, rating.score, right - denomW - 10, baseY, 114, 76, scoreColor, scoreColor, scoreColor, textAlpha)

    const waveEnv = [0.28, 0.52, 0.8, 0.46, 0.94, 0.68, 0.36, 0.86, 1.0, 0.62, 0.9, 0.74, 0.42, 0.84, 0.56, 0.76, 0.48, 0.6, 0.3]
    const barW = 8
    const barGap = 8
    const totalW = waveEnv.length * barW + (waveEnv.length - 1) * barGap
    const startX = right - totalW
    const cy = topY + 114
    const maxH = 34
    const level = Math.max(0, Math.min(1, model.stars / 5)) * waveEnv.length

    for (let i = 0; i < waveEnv.length; i++) {
      const h = Math.max(6, Math.round(maxH * waveEnv[i]))
      const bx = startX + i * (barW + barGap)
      const by = Math.round(cy - h / 2)
      const part = Math.max(0, Math.min(1, level - i))
      ctx.save()
      ctx.fillStyle = pal.divider
      roundRect(ctx, bx, by, barW, h, barW / 2)
      ctx.fill()
      if (hasScore && part > 0.02) {
        ctx.clip()
        ctx.fillStyle = pal.accent
        ctx.globalAlpha = part < 1 ? 0.35 + 0.65 * part : 1
        ctx.fillRect(bx, by, barW * part, h)
      }
      ctx.restore()
    }
  } else if (style === 'editorial-decimal') {
    const baseY = rating.top + ratingOffsetY + 96
    const denomFont = mono(26, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.62
    ctx.fillText('/5', right, baseY)
    ctx.restore()

    const scoreColor = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(
      ctx,
      rating.score,
      right - denomW - 10,
      baseY,
      126,
      82,
      scoreColor,
      scoreColor,
      scoreColor,
      textAlpha,
    )

    const { count, width: segW, gap: segGap } = RATING_BARS
    const segH = 6
    const barY = rating.top + ratingOffsetY + 118
    for (let i = 0; i < count; i++) {
      const sx = rating.barsX + i * (segW + segGap)
      const fill = Math.max(0, Math.min(1, model.stars - i))
      ctx.save()
      ctx.fillStyle = pal.hairline
      roundRect(ctx, sx, barY, segW, segH, 3)
      ctx.fill()
      if (fill > 0.02) {
        ctx.clip()
        ctx.fillStyle = pal.textPrimary
        ctx.fillRect(sx, barY, segW * fill, segH)
      }
      ctx.restore()
    }
  } else if (style === 'vu-meter') {
    const baseY = rating.top + ratingOffsetY + 92
    const denomFont = mono(24, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.58
    ctx.fillText('/5', right, rating.top + ratingOffsetY + 26)
    ctx.restore()

    const scoreColor = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(
      ctx,
      rating.score,
      right - denomW - 8,
      baseY,
      120,
      78,
      scoreColor,
      scoreColor,
      scoreColor,
      textAlpha,
    )

    const tickCount = 15
    const tickW = 12
    const tickGap = 8
    const tickH = 16
    const totalW = tickCount * tickW + (tickCount - 1) * tickGap
    const startX = right - totalW
    const barY = rating.top + ratingOffsetY + 112
    const level = Math.max(0, Math.min(5, model.stars)) * 3
    for (let i = 0; i < tickCount; i++) {
      const tx = startX + i * (tickW + tickGap)
      const tickFill = Math.max(0, Math.min(1, level - i))
      ctx.save()
      ctx.fillStyle = pal.divider
      roundRect(ctx, tx, barY, tickW, tickH, 2)
      ctx.fill()
      if (tickFill > 0.1) {
        ctx.fillStyle = i >= 12 ? pal.accent : pal.textPrimary
        ctx.globalAlpha = Math.min(1, 0.35 + tickFill * 0.65)
        roundRect(ctx, tx, barY, tickW, tickH, 2)
        ctx.fill()
      }
      ctx.restore()
    }
  } else if (style === 'ink-accent') {
    const baseY = rating.top + ratingOffsetY + 96
    const denomFont = mono(26, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.6
    ctx.fillText('/5', right, baseY)
    ctx.restore()

    const inkCol = hasScore ? pal.textPrimary : pal.textLabel
    const dotCol = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(
      ctx,
      rating.score,
      right - denomW - 10,
      baseY,
      126,
      86,
      inkCol,
      dotCol,
      inkCol,
      textAlpha,
    )

    const { count, width: segW, gap: segGap } = RATING_BARS
    const segH = 7
    const barY = rating.top + ratingOffsetY + 118
    for (let i = 0; i < count; i++) {
      const sx = rating.barsX + i * (segW + segGap)
      const fill = Math.max(0, Math.min(1, model.stars - i))
      ctx.save()
      ctx.fillStyle = pal.divider
      roundRect(ctx, sx, barY, segW, segH, 3.5)
      ctx.fill()
      if (fill > 0.02) {
        ctx.clip()
        ctx.fillStyle = pal.accent
        ctx.fillRect(sx, barY, segW * fill, segH)
      }
      ctx.restore()
    }
  } else if (style === 'eyebrow-panel') {
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = mono(18, 600)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.58
    ctx.letterSpacing = '3px'
    ctx.fillText('RATING', right, rating.top + ratingOffsetY + 18)
    ctx.restore()

    const baseY = rating.top + ratingOffsetY + 102
    const denomFont = mono(24, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.6
    ctx.fillText('/5', right, baseY)
    ctx.restore()

    const scoreColor = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(
      ctx,
      rating.score,
      right - denomW - 10,
      baseY,
      106,
      72,
      scoreColor,
      scoreColor,
      scoreColor,
      textAlpha,
    )

    const trackW = 302
    const trackH = 6
    const trackX = right - trackW
    const barY = rating.top + ratingOffsetY + 122
    const ratio = Math.max(0, Math.min(1, model.stars / 5))
    ctx.save()
    ctx.fillStyle = pal.divider
    roundRect(ctx, trackX, barY, trackW, trackH, 3)
    ctx.fill()
    if (ratio > 0.01) {
      ctx.save()
      roundRect(ctx, trackX, barY, trackW, trackH, 3)
      ctx.clip()
      ctx.fillStyle = pal.accent
      ctx.fillRect(trackX, barY, trackW * ratio, trackH)
      ctx.restore()
    }
    ctx.fillStyle = pal.bg
    for (let i = 1; i < 5; i++) {
      ctx.fillRect(trackX + Math.round((trackW * i) / 5) - 1, barY, 2, trackH)
    }
    ctx.restore()
  } else if (style === 'mono-badge') {
    const ruleW = 302
    const ruleH = 3
    const ruleX = right - ruleW
    const ruleY = rating.top + ratingOffsetY + 10
    const ratio = Math.max(0, Math.min(1, model.stars / 5))
    ctx.save()
    ctx.fillStyle = pal.divider
    roundRect(ctx, ruleX, ruleY, ruleW, ruleH, 1.5)
    ctx.fill()
    if (ratio > 0.01) {
      ctx.clip()
      ctx.fillStyle = pal.accent
      ctx.fillRect(ruleX, ruleY, ruleW * ratio, ruleH)
    }
    ctx.restore()

    const baseY = rating.top + ratingOffsetY + 118
    const denomFont = mono(26, 500)
    const denomW = measureText(ctx, '/5', denomFont)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = denomFont
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.58
    ctx.fillText('/5', right, baseY)
    ctx.restore()

    const scoreColor = hasScore ? pal.accent : pal.textLabel
    drawSplitScoreText(
      ctx,
      rating.score,
      right - denomW - 10,
      baseY,
      128,
      84,
      scoreColor,
      scoreColor,
      scoreColor,
      textAlpha,
    )
  }

  if (underRating) {
    const priceY = rating.top + ratingOffsetY + 158
    const labelFont = mono(20, 500)
    const valFont = mono(26, 700)
    const valW = measureText(ctx, priceText, valFont)
    ctx.save()
    ctx.textAlign = 'right'
    ctx.textBaseline = 'alphabetic'
    ctx.font = valFont
    ctx.fillStyle = pal.textPrimary
    ctx.fillText(priceText, right, priceY)
    ctx.font = labelFont
    ctx.fillStyle = pal.textLabel
    ctx.fillText('参考价', right - valW - 10, priceY)
    ctx.restore()
  }
}

/**
 * C 式正文：左侧 4px 信号红竖引线 + 干净阅读行距。
 */
function drawBodyBlock(
  ctx: Ctx2D,
  block: { top: number; height: number },
  lines: string[],
  bodyFont: number,
  lineHeight: number,
  pal: Palette,
  placeholder?: string,
) {
  if (lines.length === 0) return
  const hasContent = lines.some((l) => l.length > 0)
  ctx.save()
  if (hasContent || placeholder) {
    ctx.fillStyle = pal.accent
    if (!hasContent) ctx.globalAlpha = 0.4
    ctx.fillRect(METRICS.textInset, block.top + 10, 4, Math.max(24, block.height - 20))
  }
  ctx.globalAlpha = 1
  ctx.font = font(bodyFont, 400)
  ctx.fillStyle = pal.textPrimary
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const textX = METRICS.textInset + 26
  lines.forEach((line, i) => {
    const y = block.top + lineHeight / 2 + i * lineHeight
    if (line) {
      ctx.fillText(line, textX, y)
    } else if (placeholder) {
      ctx.save()
      ctx.globalAlpha = 0.55
      ctx.fillStyle = pal.textLabel
      ctx.fillText(placeholder, textX, y)
      ctx.restore()
    }
  })
  ctx.restore()
}

/**
 * C 式双顶线对称参数表：修复左右列间距不对称问题，左右两列严格使用相同的 labelOffset。
 */
function drawParams(
  ctx: Ctx2D,
  block: { top: number; height: number },
  model: CardModel,
  pal: Palette,
  rowH: number,
  fontPx: number,
) {
  const rows = Math.ceil(model.params.length / 2)
  const totalH = rows * rowH
  const left = METRICS.textInset
  const contentW = METRICS.width - METRICS.textInset * 2
  const colW = (contentW - 36) / 2
  const x2 = left + colW + 36
  const labelOffset = METRICS.paramLabelX
  const maxValW = colW - labelOffset - 8

  ctx.save()
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'

  // C 式双顶线（3px 主线 + 1px 副细线）
  ctx.fillStyle = pal.divider
  ctx.fillRect(left, block.top, contentW, 3)
  ctx.fillStyle = pal.hairline
  ctx.fillRect(left, block.top + 6, contentW, 1)

  // 每行底线
  for (let i = 1; i <= rows; i++) {
    const y = block.top + i * rowH - 1
    ctx.fillStyle = pal.hairline
    ctx.fillRect(left, y, contentW, 1.5)
  }
  // 中缝细线
  ctx.fillStyle = pal.hairline
  ctx.fillRect(left + contentW / 2, block.top + 10, 1.5, Math.max(0, totalH - 18))

  const labelFont = mono(fontPx - 5, 500)
  const valueFont = font(fontPx, 500)
  for (let i = 0; i < rows; i++) {
    const leftItem = model.params[i]
    const rightItem = model.params[i + rows]
    const cy = block.top + rowH / 2 + i * rowH + 2

    if (leftItem) {
      ctx.font = labelFont
      ctx.fillStyle = pal.textLabel
      ctx.fillText(leftItem.label, left + 4, cy)
      const leftVal = leftItem.value || (model.placeholders === false ? '' : '请选择')
      if (leftVal) {
        ctx.font = valueFont
        ctx.fillStyle = leftItem.value ? pal.textValue : pal.textLabel
        ctx.globalAlpha = leftItem.value ? 1 : 0.55
        ctx.fillText(ellipsize(ctx, leftVal, valueFont, maxValW), left + labelOffset, cy)
        ctx.globalAlpha = 1
      }
    }

    if (rightItem) {
      ctx.font = labelFont
      ctx.fillStyle = pal.textLabel
      ctx.fillText(rightItem.label, x2, cy)
      const rightVal = rightItem.value || (model.placeholders === false ? '' : '请选择')
      if (rightVal) {
        ctx.font = valueFont
        ctx.fillStyle = rightItem.value ? pal.textValue : pal.textLabel
        ctx.globalAlpha = rightItem.value ? 1 : 0.55
        ctx.fillText(ellipsize(ctx, rightVal, valueFont, maxValW), x2 + labelOffset, cy)
        ctx.globalAlpha = 1
      }
    }
  }
  ctx.restore()
}

function drawFooter(
  ctx: Ctx2D,
  block: { top: number; height: number },
  model: CardModel,
  pal: Palette,
  footerActions: boolean,
) {
  const size = METRICS.avatarSize
  const cy = block.top + size / 2
  const left = METRICS.footerLeft
  const right = METRICS.width - METRICS.textInset

  const ax = left + size / 2
  const avatarImg = model.reviewer?.avatarUrl ? avatarCache.get(model.reviewer.avatarUrl) : null
  ctx.save()
  if (avatarImg) {
    roundRect(ctx, left, cy - size / 2, size, size, 16)
    ctx.clip()
    ctx.drawImage(avatarImg, left, cy - size / 2, size, size)
  } else {
    roundRect(ctx, left, cy - size / 2, size, size, 16)
    ctx.fillStyle = pal.avatarPlaceholder
    ctx.fill()
    if (model.reviewer?.name) {
      ctx.font = mono(28, 700)
      ctx.fillStyle = pal.textPrimary
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(Array.from(model.reviewer.name)[0], ax, cy)
    }
  }
  ctx.restore()

  const nameX = left + size + METRICS.nameGap
  const name = model.reviewer?.name ?? ''
  const nameText = name || (model.placeholders === false ? '' : '请输入署名')
  const nameFont = font(METRICS.nameFont, 600)
  const { x: actionsX, halfGap } = EDITOR_FOOTER_ACTIONS
  const displayName = footerActions
    ? ellipsize(ctx, nameText, nameFont, actionsX - halfGap - nameX)
    : nameText
  ctx.save()
  ctx.font = nameFont
  ctx.fillStyle = name ? pal.textPrimary : pal.textLabel
  if (!name) ctx.globalAlpha = 0.55
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(displayName, nameX, cy)
  ctx.restore()

  if (!footerActions) {
    ctx.save()
    ctx.font = mono(19, 500)
    ctx.fillStyle = pal.textLabel
    ctx.globalAlpha = 0.78
    ctx.textBaseline = 'middle'
    ctx.letterSpacing = '1.4px'
    const tagX = nameX + measureText(ctx, nameText, nameFont) + 22
    ctx.fillText('AUDIO JOURNAL', tagX, cy)
    ctx.restore()
  }

  if (model.reviewer?.date) {
    ctx.save()
    ctx.font = mono(METRICS.dateFont, 400)
    ctx.fillStyle = pal.textLabel
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.letterSpacing = '1px'
    if (footerActions) {
      ctx.fillText(model.reviewer.date, right, cy, right - actionsX - halfGap)
    } else {
      ctx.fillText(model.reviewer.date, right, cy)
    }
    ctx.restore()
  }
}

export type PaintOptions = {
  paperFinish?: boolean
  footerActions?: boolean
  palette?: Palette
  reuseCanvas?: boolean
}

/** 把卡片画进指定 2D 上下文；返回排版结果供热区/调试使用。 */
export async function paintCard(
  ctx: Ctx2D,
  model: CardModel,
  ratio: RatioKey = model.ratio,
  { paperFinish = true, footerActions = false, palette }: PaintOptions = {},
): Promise<CardLayout> {
  const pal = palette ?? PALETTES[model.theme]
  const layout = layoutCard(ctx, model, ratio)
  const H = layout.height

  ctx.save()
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.fillStyle = pal.bg
  ctx.fillRect(0, 0, METRICS.width, H)

  if (paperFinish) drawPaper(ctx, METRICS.width, H, pal)

  let img: HTMLImageElement | null = null
  if (model.coverUrl) {
    try {
      img = await loadImage(model.coverUrl)
    } catch {
      img = null
    }
  }
  if (model.reviewer?.avatarUrl) {
    const cached = avatarCache.get(model.reviewer.avatarUrl)
    if (cached) {
      avatarCache.delete(model.reviewer.avatarUrl)
      avatarCache.set(model.reviewer.avatarUrl, cached)
    } else {
      try {
        if (avatarCache.size >= MAX_AVATAR_CACHE) {
          const oldest = avatarCache.keys().next().value
          if (oldest !== undefined) avatarCache.delete(oldest)
        }
        avatarCache.set(model.reviewer.avatarUrl, await loadImage(model.reviewer.avatarUrl))
      } catch {
        /* 保留首字占位 */
      }
    }
  }

  await drawMasthead(ctx, layout.blocks.brand, model, pal)
  drawFramedCover(ctx, layout.cover, model, pal, img)
  drawSplitHeader(ctx, layout, model, pal)

  drawBodyBlock(
    ctx,
    layout.blocks.body,
    layout.bodyLines,
    layout.bodyFont,
    layout.bodyLineHeight,
    pal,
    model.placeholders === false ? undefined : '请输入正文…',
  )

  if (!layout.hideParams && layout.blocks.params) {
    drawParams(ctx, layout.blocks.params, model, pal, layout.paramRow, layout.paramFont)
  }

  drawRadar(ctx, layout.blocks.radar.cx, layout.blocks.radar.cy, model.radar, pal, {
    radius: layout.blocks.radar.radius,
    labelFont: font(
      Math.max(
        22,
        Math.round(
          METRICS.radarLabelFont * (0.62 + (0.38 * layout.blocks.radar.radius) / METRICS.radarRadius),
        ),
      ),
      400,
    ),
    scoreFont: mono(
      Math.max(
        32,
        Math.round(
          METRICS.radarScoreFont * (0.62 + (0.38 * layout.blocks.radar.radius) / METRICS.radarRadius),
        ),
      ),
      600,
    ),
  })

  const d = layout.blocks.divider
  ctx.save()
  ctx.fillStyle = pal.divider
  ctx.fillRect(
    METRICS.dividerInset,
    d.top,
    METRICS.width - METRICS.dividerInset * 2,
    METRICS.dividerHeight,
  )
  ctx.restore()

  drawFooter(ctx, layout.blocks.footer, model, pal, footerActions)
  ctx.restore()
  return layout
}

/** 离屏渲染到独立 canvas（导出/缩略图共用同一引擎；预览可开启 reuseCanvas 避免频繁分配大图）。 */
export async function renderToCanvas(
  model: CardModel,
  ratio: RatioKey = model.ratio,
  options?: PaintOptions,
): Promise<{ canvas: HTMLCanvasElement; layout: CardLayout }> {
  const targetW = METRICS.width
  const targetH = RATIOS[ratio].height
  let canvas: HTMLCanvasElement
  if (options?.reuseCanvas) {
    if (!reusablePreviewCanvas) reusablePreviewCanvas = document.createElement('canvas')
    canvas = reusablePreviewCanvas
  } else {
    canvas = document.createElement('canvas')
  }
  if (canvas.width !== targetW) canvas.width = targetW
  if (canvas.height !== targetH) canvas.height = targetH
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法获取 2D 上下文')
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, targetW, targetH)
  const layout = await paintCard(ctx, model, ratio, options)
  return { canvas, layout }
}
