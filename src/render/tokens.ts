/**
 * 设计 token 与度量。
 * 所有数值都是「1080 宽画布下的像素」，是唯一真源；渲染时不做二次换算。
 *
 * v3（A 配色 + B 分栏评分 + C 刊头与版式融合）：
 * 精密中性纸面 + 信号红读数 + 分栏标题评分 + 刊头与引线版式。
 */

export type Theme = 'dark' | 'light'
export type RatioKey = 'native' | 'r3x4' | 'r9x16'

export interface Palette {
  /** 纸面底色 */
  bg: string
  /** 正文/主标题墨色 */
  textPrimary: string
  /** 次级说明文字（标签、日期） */
  textLabel: string
  /** 数值文字 */
  textValue: string
  /** 唯一强调色（信号红）：用于评分读数、雷达折线、正文引线 */
  accent: string
  /** 雷达数据面：顶点描边 + 折线 */
  radarStroke: string
  /** 封面占位框外的软阴影 */
  cardShadow: string
  /** 星标/刻度主色 */
  gold: string
  /** 胶囊底 */
  pillBg: string
  /** 胶囊字 */
  pillText: string
  /** 分区分割线（强） */
  divider: string
  /** 分区内的细分割线（弱，用于参数网格的行线） */
  hairline: string
  radarGrid: string
  radarAxis: string
  radarFill: string
  dotOuter: string
  dotInner: string
  coverRadius: number
  coverFeather: number
  /** 胶片颗粒强度 0–1（0 = 关） */
  grainAlpha: number
  /** 药膜光晕：纸面中心提亮、四角压暗 */
  paperLight: string
  paperShade: string
  /** 头像占位底色 */
  avatarPlaceholder: string
  /** 图片占位虚线框 */
  placeholderStroke: string
  placeholderFill: string
}

export const PALETTES: Record<Theme, Palette> = {
  dark: {
    bg: '#15171a',
    textPrimary: '#f1f3f5',
    textLabel: '#9197a0',
    textValue: '#f1f3f5',
    accent: '#ff334b',
    radarStroke: '#ff334b',
    cardShadow: 'rgba(0, 0, 0, 0.45)',
    gold: '#f1f3f5',
    pillBg: 'rgba(241, 243, 245, 0.08)',
    pillText: '#c8cdd4',
    divider: 'rgba(241, 243, 245, 0.18)',
    hairline: 'rgba(241, 243, 245, 0.09)',
    radarGrid: 'rgba(241, 243, 245, 0.15)',
    radarAxis: 'rgba(241, 243, 245, 0.25)',
    radarFill: 'rgba(255, 51, 75, 0.15)',
    dotOuter: '#ff334b',
    dotInner: '#15171a',
    coverRadius: 8,
    coverFeather: 76,
    grainAlpha: 0.06,
    paperLight: 'rgba(255, 255, 255, 0.03)',
    paperShade: 'rgba(0, 0, 0, 0.24)',
    avatarPlaceholder: '#25282e',
    placeholderStroke: 'rgba(241, 243, 245, 0.20)',
    placeholderFill: 'rgba(241, 243, 245, 0.04)',
  },
  light: {
    bg: '#f4f5f6',
    textPrimary: '#111315',
    textLabel: '#676d76',
    textValue: '#111315',
    accent: '#d71921',
    radarStroke: '#d71921',
    cardShadow: 'rgba(17, 19, 21, 0.16)',
    gold: '#111315',
    pillBg: 'rgba(17, 19, 21, 0.055)',
    pillText: '#2c3138',
    divider: 'rgba(17, 19, 21, 0.16)',
    hairline: 'rgba(17, 19, 21, 0.09)',
    radarGrid: 'rgba(17, 19, 21, 0.10)',
    radarAxis: 'rgba(17, 19, 21, 0.20)',
    radarFill: 'rgba(215, 25, 33, 0.08)',
    dotOuter: '#d71921',
    dotInner: '#f4f5f6',
    coverRadius: 8,
    coverFeather: 76,
    grainAlpha: 0.06,
    paperLight: 'rgba(255, 255, 255, 0.22)',
    paperShade: 'rgba(17, 19, 21, 0.05)',
    avatarPlaceholder: '#e2e5e9',
    placeholderStroke: 'rgba(17, 19, 21, 0.20)',
    placeholderFill: 'rgba(17, 19, 21, 0.035)',
  },
}

/** 画布尺寸：宽度恒定 1080，高度随比例变化。 */
export const RATIOS: Record<RatioKey, { height: number; label: string }> = {
  native: { height: 2344, label: '1:2.17 小红书长图' },
  r3x4: { height: 1440, label: '1:1.33 3:4' },
  r9x16: { height: 1920, label: '1:1.78 9:16' },
}

/**
 * 版面水平基准：统一 64px 栏栅，让刊头、封面、标题、参数、雷达、页脚落在同一条竖线上。
 */
export const METRICS = {
  width: 1080,

  coverInset: 64,
  coverHeight: 590,

  textInset: 64,

  brandFont: 30,
  brandLineHeight: 46,
  brandInk: 30,
  brandLetterSpacing: 1.5,

  eyebrowFont: 24,
  eyebrowLineHeight: 32,
  eyebrowGap: 10,

  titleFont: 60,
  titleLineHeight: 72,
  titleLetterSpacing: -0.8,

  scoreSize: 126,
  scoreLead: 0.92,
  starSize: 30,
  starGap: 12,
  specFont: 26,
  specGap: 22,

  bodyFont: 41,
  bodyLineHeight: 64,

  paramFont: 31,
  paramRowHeight: 68,
  paramLabelX: 104,
  paramValueX: 104,
  paramLabel2X: 500,
  paramValue2X: 604,

  pillFont: 21,
  pillPadX: 20,
  pillHeight: 44,
  pillRadius: 6,

  radarRadius: 210,
  radarLabelFont: 30,
  radarLabelGap: 54,
  radarLabelGapBottom: 34,
  radarLineWidth: 5,
  radarGridWidth: 2,
  radarRings: 5,
  radarDash: [] as number[],
  radarDotR: 5,
  radarScoreFont: 44,

  dividerHeight: 2.5,
  dividerInset: 64,
  footerLeft: 64,
  nameGap: 20,

  avatarSize: 68,
  nameFont: 32,
  dateFont: 26,
}

/** 编辑预览署名行的操作按钮横坐标和两侧净空。 */
export const EDITOR_FOOTER_ACTIONS = { x: METRICS.width / 2, halfGap: 160 }

/**
 * 段间距：一律按「墨迹盒」定义，渲染时按盒内边距换算。
 */
export const INK_GAPS = {
  coverToBrand: 32,
  brandToTitle: 42,
  titleToRating: 48,
  ratingToBody: 34,
  bodyToParams: 60,
  paramsToRadar: 54,
  radarToDivider: 68,
  dividerToFooter: 36,
}

export const PAGE = {
  top: 56,
  bottom: 52,
}

/** 适配策略下限/上限（超出即提示，不静默裁切）。 */
export const FIT = {
  coverMinScale: 0.55,
  gapMinScale: 0.58,
  gapMaxScale: 1.5,
  bodyFontMin: 36,
}

/** 中文正文：系统无衬线；英文/数字标签：等宽，像硬件铭牌与仪表读数。 */
export const FONT_STACK =
  'system-ui, -apple-system, "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif'
export const MONO_STACK =
  '"JetBrains Mono", "SFMono-Regular", "SF Mono", ui-monospace, Menlo, Consolas, "Liberation Mono", monospace'

export const font = (size: number, weight: number) => `${weight} ${size}px ${FONT_STACK}`
export const mono = (size: number, weight: number) => `${weight} ${size}px ${MONO_STACK}`
