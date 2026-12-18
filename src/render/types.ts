import type { RatioKey, Theme } from './tokens'

export interface ParamPair {
  /** 维度展示名（可能随后改文案，数据以 dim 为准） */
  label: string
  /** 卡片上呈现的合成文本；未评价时为空串 */
  value: string
  /** 稳定的维度 key（新数据）；旧数据可能缺失 */
  dim?: string
  /** 主属性选中项（新数据） */
  primary?: string
  /** 附加多选项：泛音质感 / 音色质感，最多 2 项 */
  extras?: string[]
}

export type RadarAxisKey = 'treble' | 'mid' | 'bass' | 'soundstage' | 'quality'

export const RADAR_AXES: { key: RadarAxisKey; label: string }[] = [
  { key: 'treble', label: '高频' },
  { key: 'mid', label: '中频' },
  { key: 'bass', label: '低频' },
  { key: 'soundstage', label: '声场' },
  { key: 'quality', label: '素质' },
]

/** 雷达值为 0–100 的整数百分比，渲染时按满径换算。 */
/** 五轴分值，满分 5，一位小数 */
export type RadarValues = Record<RadarAxisKey, number>

export type PriceLayout = 'split-right' | 'under-rating' | 'prefix-inline' | 'stacked'

export type ScoreStyle =
  | 'current'
  | 'struct-1a-ink'
  | 'struct-1a-order'
  | 'struct-1a-capsule'
  | 'struct-eyebrow'
  | 'struct-eyebrow-bold'
  | 'struct-eyebrow-pill'
  | 'struct-spec-right'
  | 'struct-inline-title'
  | 'struct-score-band'
  | 'struct-band-open'
  | 'struct-band-centered'
  | 'grid-stack'
  | 'grid-stack-div'
  | 'grid-span'
  | 'compact-nodivider'
  | 'compact-balanced'
  | 'compact-balanced-tight'
  | 'compact-follow'
  | 'compact-price-bridge'
  | 'compact-large-nodiv'
  | 'gain-dial'
  | 'editorial-fraction'
  | 'vu-needle'
  | 'hires-stamp'
  | 'waveform'
  | 'cover-overlay'
  | 'eq-left'
  | 'stepped-bar'
  | 'tuner-scale'
  | 'audio-plaque'
  | 'eq-left-ink'
  | 'editorial-decimal'
  | 'vu-meter'
  | 'ink-accent'
  | 'eyebrow-panel'
  | 'mono-badge'

const PRICE_CURRENCY_PREFIX = /^(?:HK\$|NT\$|US\$|[¥￥$€£₩]|(?:RMB|CNY|USD|HKD|NTD|TWD|EUR|GBP|JPY)\b)/i
const PRICE_UNIT_SUFFIX = /(?:元|块|美元|美金|港币|台币|欧元|英镑|日元|円)$/
const BARE_CURRENCY_SYMBOL = /^(?:HK\$|NT\$|US\$|[¥￥$€£₩]|(?:RMB|CNY|USD|HKD|NTD|TWD|EUR|GBP|JPY))$/i

/** 规范化参考售价：数字开头自动补 ¥，全角 ￥ 规范为 ¥，仅剩孤立币种符号时视为空。 */
export function formatPrice(raw?: string): string {
  const s = (raw ?? '').trim()
  if (!s || BARE_CURRENCY_SYMBOL.test(s)) return ''
  if (s.startsWith('￥')) return `¥${s.slice(1).trimStart()}`
  if (PRICE_CURRENCY_PREFIX.test(s) || PRICE_UNIT_SUFFIX.test(s)) return s
  if (/^\d/.test(s)) return `¥${s}`
  return s
}

export interface CardModel {
  brand: string
  /** 品牌字标图片（透明底 PNG）；缺省时按文字渲染 brand */
  brandLogoUrl?: string
  /** 标题上方的单行眉标文字（可选，如系列名 / 定位 / 来源说明），留空时导出自动收起 */
  eyebrow?: string
  title: string
  /** 耳机品牌与型号（可选，二者合成 title；用于档案复用与规则化标题） */
  hpBrand?: string
  hpModel?: string
  /** 用户直接改过标题时置 true：品牌/型号不再自动覆盖标题 */
  titleManual?: boolean
  spec?: string
  /** 可选参考售价文案（如 ¥129 / $1999），留空时不显示 */
  price?: string
  /** 参考售价排布样式，缺省 prefix-inline */
  priceLayout?: PriceLayout
  /** 0–5，支持 0.5 步进 */
  stars: number
  /** 评分模块样式（预览/实验用，缺省 current） */
  scoreStyle?: ScoreStyle
  body: string
  /** 固定 10 项，按「左列 5 行 → 右列 5 行」排列 */
  params: ParamPair[]
  radar: RadarValues
  coverUrl: string
  /** 封面裁切：焦点 0–1、缩放 1–3（默认居中、无缩放） */
  coverFocusX?: number
  coverFocusY?: number
  coverZoom?: number
  /** 封面底部是否羽化（缺省 true）；false 时硬边收口 */
  /** 编辑态是否绘制「请输入…」占位提示；导出成图时传 false */
  placeholders?: boolean
  coverFeather?: boolean
  /** 是否显示参数栏（缺省 true）；false 时整块不绘制、不留空白 */
  paramsVisible?: boolean
  /** 3:4 版式取舍：cover 封面优先 / even 平衡 / content 内容优先（雷达+正文）；缺省 even */
  fitPref?: 'cover' | 'even' | 'content'
  reviewer?: { name: string; date?: string; avatarUrl?: string }
  pill?: string
  theme: Theme
  ratio: RatioKey
}

export const EMPTY_CARD: CardModel = {
  brand: 'EarCard',
  title: '',
  spec: '',
  price: '',
  stars: 4,
  body: '',
  params: [],
  radar: { treble: 3.5, mid: 3.5, bass: 3.5, soundstage: 3.5, quality: 3.5 },
  coverUrl: '',
  pill: '短评',
  theme: 'light',
  ratio: 'native',
}
