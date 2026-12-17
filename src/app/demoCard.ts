import type { CardModel } from '../render/types'
import { DIMENSIONS, paramFor } from './lexicon'

function todayISO(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function buildDemoCoverDataUrl(opts?: {
  bg?: string
  surface?: string
  ink?: string
  accent?: string
  label?: string
  variant?: number
  theme?: 'light' | 'dark'
}): string {
  const isDark = opts?.theme === 'dark'
  const bg = opts?.bg ?? (isDark ? '#1A1C20' : '#F3EFE6')
  const surface = opts?.surface ?? (isDark ? '#23262C' : '#FBF8F1')
  const ink = opts?.ink ?? (isDark ? '#F1F3F5' : '#181816')
  const accent = opts?.accent ?? (isDark ? '#FF3B30' : '#C92A1D')
  const variant = ((opts?.variant ?? 0) % 6 + 6) % 6
  const specCode = opts?.label ?? `EARCARD · ACOUSTIC SPEC 0${variant + 1}`

  // 按变体微调声波弧半径与条形柱高度，区分多张示例卡
  const ringR = [92, 108, 86, 114, 98, 104][variant]
  const barHeights = [
    [28, 44, 64, 50, 34],
    [36, 56, 46, 68, 40],
    [48, 34, 62, 42, 54],
    [26, 52, 70, 56, 30],
    [40, 60, 48, 38, 64],
    [32, 48, 66, 60, 38],
  ][variant]

  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="952" height="590" viewBox="0 0 952 590">',
    `<rect width="952" height="590" fill="${bg}" />`,
    `<rect x="28" y="28" width="896" height="534" rx="18" fill="${surface}" stroke="${ink}" stroke-opacity="0.1" stroke-width="2" />`,
    // 精密网格横线
    `<g stroke="${ink}" stroke-opacity="0.06" stroke-width="1.5">`,
    '<line x1="64" y1="130" x2="888" y2="130" />',
    '<line x1="64" y1="295" x2="888" y2="295" />',
    '<line x1="64" y1="460" x2="888" y2="460" />',
    '<line x1="476" y1="68" x2="476" y2="522" />',
    '</g>',
    // 同心声波圆弧
    `<g fill="none" stroke="${ink}" stroke-opacity="0.14" stroke-width="2">`,
    `<circle cx="476" cy="295" r="${ringR}" />`,
    `<circle cx="476" cy="295" r="${ringR + 58}" stroke-dasharray="7 7" />`,
    `<circle cx="476" cy="295" r="${ringR + 116}" stroke-opacity="0.08" />`,
    '</g>',
    // 极简入耳声腔几何轮廓（左/右对称声学结构）
    `<g fill="none" stroke="${ink}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">`,
    '<path d="M352 295c0-46 36-82 82-82 28 0 50 16 58 40 6 18 4 38-6 54-12 20-18 32-18 54 0 22-14 38-34 38-20 0-34-16-34-36" />',
    `<circle cx="424" cy="284" r="18" stroke="${accent}" stroke-width="3.5" />`,
    '</g>',
    // 右侧信号红三段/五段电平条与测点
    `<circle cx="596" cy="212" r="8" fill="${accent}" />`,
    barHeights
      .map((h, i) => {
        const x = 528 + i * 24
        const y = 344 - h
        const opacity = i >= 2 ? '1' : '0.32'
        const fill = i >= 2 ? accent : ink
        return `<rect x="${x}" y="${y}" width="12" height="${h}" rx="6" fill="${fill}" fill-opacity="${opacity}" />`
      })
      .join(''),
    // 四角工程对位刻度
    `<g stroke="${ink}" stroke-opacity="0.32" stroke-width="2">`,
    '<path d="M56 76v-20h20M896 76v-20h-20M56 514v20h20M896 514v20h-20" fill="none" />',
    '</g>',
    // 铭牌标注（纯英文等宽字符避免无字体乱码）
    `<text x="64" y="96" fill="${ink}" fill-opacity="0.58" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="18" font-weight="600" letter-spacing="2.2">${specCode}</text>`,
    `<text x="888" y="506" text-anchor="end" fill="${ink}" fill-opacity="0.45" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="16" font-weight="500" letter-spacing="1.6">20Hz — 20kHz · REF CURVE</text>`,
    '</svg>',
  ].join('')

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

const DEMO_PARAM_VALUES: Record<string, string> = {
  brightness: '中性',
  distance: '适中',
  bassAmount: '适中',
  separation: '清晰',
  overtone: '自然',
  extension: '充分',
  sibilance: '轻微',
  subBass: '较深',
  imaging: '准确',
  timbre: '中性偏暖',
}

export function createDemoCardModel(opts?: {
  reviewerName?: string
  reviewerAvatar?: string
  date?: string
  theme?: 'light' | 'dark'
  palette?: { bg?: string; surface?: string; ink?: string; accent?: string }
  variant?: number
  overrides?: Partial<CardModel>
}): CardModel {
  const theme = opts?.theme ?? 'light'
  const variant = opts?.variant ?? 0
  const params = DIMENSIONS.map((dim) => paramFor(dim, DEMO_PARAM_VALUES[dim.key] ?? '适中'))
  const coverUrl = buildDemoCoverDataUrl({
    theme,
    bg: opts?.palette?.bg,
    surface: opts?.palette?.surface,
    ink: opts?.palette?.ink,
    accent: opts?.palette?.accent,
    variant,
  })

  return {
    brand: 'EarCard',
    brandLogoUrl: undefined,
    title: 'EarCard Studio 01',
    hpBrand: 'EarCard',
    hpModel: 'Studio 01',
    spec: '1圈2铁（示例规格）',
    price: '¥1,299',
    stars: 4.5,
    body: '三频分布均衡自然，低频收放利落且保留适度氛围感。人声结像清晰靠中，高频顺滑耐听、无明显齿音，整体属于久听不累的参考向调音。',
    params,
    radar: { treble: 4.3, mid: 4.2, bass: 4.0, soundstage: 4.1, quality: 4.4 },
    coverUrl,
    reviewer: {
      name: opts?.reviewerName ?? '我的署名',
      date: opts?.date ?? todayISO(),
      avatarUrl: opts?.reviewerAvatar,
    },
    pill: '短评',
    theme,
    ratio: 'native',
    placeholders: true,
    paramsVisible: true,
    ...opts?.overrides,
  }
}
