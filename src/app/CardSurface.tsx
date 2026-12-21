import { memo, useEffect, useRef, useState } from 'react'
import { renderToCanvas } from '../render/draw'
import { EDITOR_FOOTER_ACTIONS, METRICS, PALETTES, RATIOS } from '../render/tokens'
import type { Palette, RatioKey } from '../render/tokens'
import type { CardModel } from '../render/types'
import type { CardLayout } from '../render/layout'

/** 画布四周留出的透明投影边距（占画布宽的比例） */
const PREP = 0.018

/** 图上可点的设计元素（卡片 px 坐标，1080 基准）。 */
export type Hit =
  | { kind: 'cover' | 'brand' | 'eyebrow' | 'title' | 'body' | 'spec' | 'footer' | 'pill' }
  | { kind: 'rating' }
  | { kind: 'radar' }
  | { kind: 'param' }

type Spot = { hit: Hit; x: number; y: number; w: number; h: number; label: string }

const CardSurface = memo(function CardSurface({
  model,
  ratio,
  palette,
  showHits,
  onHit,
  onLayout,
  onActions,
  actionsOpen,
}: {
  model: CardModel
  ratio: RatioKey
  palette?: Palette
  showHits: boolean
  onHit: (hit: Hit) => void
  onLayout?: (layout: CardLayout) => void
  onActions: () => void
  actionsOpen: boolean
}) {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const seq = useRef(0)
  const onLayoutRef = useRef(onLayout)
  useEffect(() => {
    onLayoutRef.current = onLayout
  }, [onLayout])
  const [layout, setLayout] = useState<CardLayout | null>(null)
  const previewInset = ratio === 'native' ? 0 : PREP

  // 排版 + 绘制：复用离屏预览画布 + rAF 合帧，仅在尺寸真正变化时重置位图
  useEffect(() => {
    let timer = 0
    let raf = 0
    let cancelled = false
    const id = ++seq.current
    const run = () => {
      if (cancelled || id !== seq.current) return
      raf = window.requestAnimationFrame(() => {
        if (cancelled || id !== seq.current) return
        void renderToCanvas(model, ratio, {
          paperFinish: ratio !== 'native',
          footerActions: true,
          palette,
          reuseCanvas: true,
        }).then(({ canvas: full, layout: lay }) => {
          if (cancelled || id !== seq.current) return
          const canvas = canvasRef.current
          const wrap = wrapRef.current
          if (!canvas || !wrap) return
          const cssW = Math.round(wrap.clientWidth)
          const dpr = window.devicePixelRatio || 1
          const bitmapW = Math.max(
            METRICS.width * 0.5,
            Math.min(METRICS.width, Math.round((cssW * dpr) / (1 + previewInset * 2))),
          )
          const bitmapH = Math.round(bitmapW * (lay.height / lay.width) * (1 + previewInset * 2))
          if (canvas.width !== bitmapW) canvas.width = bitmapW
          if (canvas.height !== bitmapH) canvas.height = bitmapH
          const ctx = canvas.getContext('2d')
          if (!ctx) return
          ctx.imageSmoothingQuality = 'high'
          ctx.clearRect(0, 0, canvas.width, canvas.height)
          const insetX = canvas.width * previewInset
          const insetY = canvas.height * previewInset
          const contentW = canvas.width - insetX * 2
          const contentH = canvas.height - insetY * 2
          if (previewInset > 0) {
            ctx.save()
            ctx.shadowColor = (palette ?? PALETTES[model.theme]).cardShadow
            ctx.shadowBlur = Math.round(canvas.width * 0.03)
            ctx.shadowOffsetY = Math.round(canvas.width * 0.008)
            ctx.fillStyle = '#000'
            ctx.fillRect(insetX, insetY, contentW, contentH)
            ctx.restore()
          }
          ctx.drawImage(full, insetX, insetY, contentW, contentH)
          setLayout(lay)
          onLayoutRef.current?.(lay)
        })
      })
    }
    timer = window.setTimeout(run, 24)
    const onResize = () => {
      window.clearTimeout(timer)
      if (raf) window.cancelAnimationFrame(raf)
      timer = window.setTimeout(run, 100)
    }
    window.addEventListener('resize', onResize)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      if (raf) window.cancelAnimationFrame(raf)
      window.removeEventListener('resize', onResize)
    }
  }, [model, ratio, previewInset, palette])

  const H = layout?.height ?? RATIOS[ratio].height

  const spots: Spot[] = []
  if (layout) {
    const b = layout.blocks
    spots.push({
      hit: { kind: 'cover' },
      x: layout.cover.x,
      y: layout.cover.y,
      w: layout.cover.w,
      h: layout.cover.h,
      label: '封面：点按上传或换图',
    })
    spots.push({
      hit: { kind: 'brand' },
      x: METRICS.textInset - 8,
      y: b.brand.height > 0 ? b.brand.top : 0,
      w: METRICS.width - METRICS.textInset * 2 + 16,
      h: b.brand.height > 0 ? b.brand.height : 48,
      label: '标语与角标',
    })
    if (b.eyebrow) {
      spots.push({
        hit: { kind: 'eyebrow' },
        x: b.eyebrow.x - 8,
        y: b.eyebrow.top - 4,
        w: b.eyebrow.w + 16,
        h: b.eyebrow.height + 8,
        label: '标题上方眉标',
      })
    }
    spots.push({
      hit: { kind: 'title' },
      x: b.title.x - 8,
      y: b.title.top,
      w: b.title.w + 16,
      h: b.title.height,
      label: '耳机名称、售价与规格',
    })
    spots.push({
      hit: { kind: 'spec' },
      x: b.spec.x - 8,
      y: b.spec.top - 4,
      w: b.spec.w + 16,
      h: b.spec.height + 8,
      label: '售价与规格',
    })
    spots.push({
      hit: { kind: 'rating' },
      x: b.rating.x - 8,
      y: b.rating.top - 4,
      w: b.rating.w + 16,
      h: b.rating.height + 8,
      label: '评分：点开可调星数或直接输入数值',
    })
    spots.push({
      hit: { kind: 'body' },
      x: METRICS.textInset - 8,
      y: b.body.top,
      w: METRICS.width - METRICS.textInset * 2 + 16,
      h: b.body.height,
      label: '正文',
    })
    if (b.params) {
      spots.push({
        hit: { kind: 'param' },
        x: METRICS.textInset - 8,
        y: b.params.top - 10,
        w: METRICS.width - METRICS.textInset * 2 + 16,
        h: b.params.height + 20,
        label: '听感标签：打开面板',
      })
    }
    spots.push({
      hit: { kind: 'footer' },
      x: 0,
      y: b.footer.top,
      w: METRICS.width,
      h: b.footer.height,
      label: '署名与日期',
    })
  }

  if (layout) {
    const r = layout.blocks.radar
    spots.push({
      hit: { kind: 'radar' },
      x: r.cx - r.radius * 1.25,
      y: r.cy - r.radius * 1.25,
      w: r.radius * 2.5,
      h: r.radius * 2.5,
      label: '雷达五轴评分',
    })
  }

  useEffect(() => {
    const wrap = wrapRef.current
    const host = wrap?.parentElement
    if (!wrap || !host || !layout) return
    const fit = () => {
      const availW = host.clientWidth
      const { paddingTop, paddingBottom } = getComputedStyle(host)
      const availH = host.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)
      if (availW <= 0 || availH <= 0) return
      // 画布与热区共用同一个等比缩放容器。
      const s = Math.min(availW / METRICS.width, availH / layout.height)
      wrap.style.width = `${Math.round(METRICS.width * s)}px`
      wrap.style.height = `${Math.round(layout.height * s)}px`
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(host)
    return () => ro.disconnect()
  }, [layout])

  const span = (size: number, total: number) => size / total * (1 - previewInset * 2)

  return (
    <div
      className={`cardWrap ${showHits ? '' : 'hitsOff'}`}
      ref={wrapRef}
    >
      <canvas ref={canvasRef} className="cardCanvas" />
      {layout ? (
        <div className="hits">
          {spots.map((s, i) => (
            <button
              key={`${s.hit.kind}-${i}`}
              className="hit"
              style={{
                left: `${(previewInset + span(s.x, METRICS.width)) * 100}%`,
                top: `${(previewInset + span(s.y, H)) * 100}%`,
                width: `${span(s.w, METRICS.width) * 100}%`,
                height: `${span(s.h, H) * 100}%`,
              }}
              aria-label={s.label}
              title={s.label}
              onClick={() => onHit(s.hit)}
            />
          ))}
        </div>
      ) : null}
      {layout ? (
        <button
          type="button"
          className="editorActions"
          style={{
            left: `${(previewInset + span(EDITOR_FOOTER_ACTIONS.x, METRICS.width)) * 100}%`,
            top: `${(previewInset + span(layout.blocks.footer.top + METRICS.avatarSize / 2, H)) * 100}%`,
          }}
          onClick={onActions}
          aria-label="卡片操作"
          aria-haspopup="dialog"
          aria-expanded={actionsOpen}
        >
          <span className="editorActionsPill" aria-hidden="true">
            <svg viewBox="0 0 20 16" fill="currentColor">
              <circle cx="4" cy="8" r="1.4" />
              <circle cx="10" cy="8" r="1.4" />
              <circle cx="16" cy="8" r="1.4" />
            </svg>
          </span>
        </button>
      ) : null}
    </div>
  )
})

export default CardSurface
