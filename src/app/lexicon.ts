import type { ParamPair } from '../render/types'

/** 10 个听感维度的稳定 key（与展示名分离，便于以后改名而不动数据）。 */
export type DimKey =
  | 'brightness'
  | 'distance'
  | 'bassAmount'
  | 'separation'
  | 'overtone'
  | 'extension'
  | 'sibilance'
  | 'subBass'
  | 'imaging'
  | 'timbre'

export interface DimensionDef {
  key: DimKey
  /** 面向用户的完整维度名（面板里用） */
  name: string
  /** 卡片上的两字短名（保持原有 2×5 版式宽度） */
  short: string
  /** single＝单选；mixed＝主属性单选 + 附加属性多选 */
  mode: 'single' | 'mixed'
  /** 主属性候选，顺序即卡片/面板里的呈现顺序 */
  options: readonly string[]
  /** 附加属性（仅 mixed）：多选，最多 max 项 */
  extra?: { label: string; max: number; options: readonly string[] }
}

/**
 * 10 个维度按卡片的两列顺序排列：
 * 左列 明暗倾向/主体距离/低频量感/分离度/泛音表现，
 * 右列 高频延伸/齿音强度/低频下潜/声像定位/音色冷暖。
 * 行配对关系即 layout 的 2×5 网格，改顺序会改变卡片版面。
 */
export const DIMENSIONS: readonly DimensionDef[] = [
  {
    key: 'brightness',
    short: '亮度',
    name: '亮度',
    mode: 'single',
    options: ['偏暗', '略暗', '中性', '略亮', '偏亮'],
  },
  {
    key: 'distance',
    short: '距离',
    name: '距离',
    mode: 'single',
    options: ['贴耳', '近场', '中距', '远场'],
  },
  {
    key: 'bassAmount',
    short: '量感',
    name: '量感',
    mode: 'single',
    options: ['偏少', '略少', '适中', '略多', '偏多'],
  },
  {
    key: 'separation',
    short: '分离',
    name: '分离',
    mode: 'single',
    options: ['粘连', '偏糊', '一般', '清晰', '分明'],
  },
  {
    key: 'overtone',
    short: '泛音',
    name: '泛音',
    mode: 'single',
    options: ['克制', '适中', '丰富'],
  },
  {
    key: 'extension',
    short: '延伸',
    name: '延伸',
    mode: 'single',
    options: ['受限', '略短', '适中', '充分'],
  },
  {
    key: 'sibilance',
    short: '齿音',
    name: '齿音',
    mode: 'single',
    options: ['不明显', '轻微', '适中', '明显', '突出'],
  },
  {
    key: 'subBass',
    short: '下潜',
    name: '下潜',
    mode: 'single',
    options: ['偏浅', '适中', '较深', '深入'],
  },
  {
    key: 'imaging',
    short: '定位',
    name: '定位',
    mode: 'single',
    options: ['模糊', '略有偏差', '基本准确', '准确', '精准'],
  },
  {
    key: 'timbre',
    short: '音色',
    name: '音色',
    mode: 'single',
    options: ['偏冷', '中性偏冷', '中性', '中性偏暖', '偏暖'],
  },
] as const

/** 兼容旧代码里的“标签名数组”用法。 */
export const PARAM_LABELS = DIMENSIONS.map((d) => d.short)

/** 旧维度名 → 稳定 key（只映射维度，不映射取值，避免把旧词硬塞进新词表）。 */
const LEGACY_DIM_MAP: Record<string, DimKey> = {
  明暗: 'brightness',
  明暗倾向: 'brightness',
  距离: 'distance',
  主体距离: 'distance',
  量感: 'bassAmount',
  低频量感: 'bassAmount',
  分离: 'separation',
  分离度: 'separation',
  泛音: 'overtone',
  泛音表现: 'overtone',
  延伸: 'extension',
  高频延伸: 'extension',
  齿音: 'sibilance',
  齿音强度: 'sibilance',
  下潜: 'subBass',
  低频下潜: 'subBass',
  定位: 'imaging',
  声像定位: 'imaging',
  音色: 'timbre',
  音色冷暖: 'timbre',
}

export const dimByKey = (key: string) => DIMENSIONS.find((d) => d.key === key)

/** 主属性 + 附加属性的展示串，卡片与面板共用。 */
export const composeParamValue = (primary?: string, extras?: string[]): string => {
  const p = primary ?? ''
  const e = (extras ?? []).filter(Boolean)
  if (!p) return e.join('·')
  return e.length ? `${p}·${e.join('·')}` : p
}

/** 由维度生成一条 ParamPair（未选时 value 为空，卡片上只显示维度名）。 */
export const paramFor = (dim: DimensionDef, primary?: string, extras?: string[]): ParamPair => ({
  label: dim.short,
  dim: dim.key,
  primary,
  extras: extras && extras.length ? extras : undefined,
  value: composeParamValue(primary, extras),
})

/** 新卡片的初始状态：10 个维度都在，但都未评价（不强制默认值）。 */
export const DEFAULT_PARAMS: ParamPair[] = DIMENSIONS.map((d) => paramFor(d))

/**
 * 兼容历史数据：
 * - 旧维度名映射到新维度名（只改名，值的原文保留，交给面板以“历史标签”呈现）；
 * - 已是新维度名或未知维度的条目原样保留，不做语义猜测。
 */
export const normalizeParams = (params: ParamPair[]): ParamPair[] => {
  return params.map((p) => {
    const dim = dimByKey(p.dim ?? '') ?? dimByKey(LEGACY_DIM_MAP[p.label] ?? '')
    if (!dim) return p
    return { ...p, label: dim.short, dim: dim.key }
  })
}

/** 面板里判断某个取值是否属于当前词表（用于区分“历史标签”）。 */
export const isKnownValue = (dim: DimensionDef, value: string) => {
  if (!value) return true
  const parts = value.split('·').filter(Boolean)
  const primary = parts[0]
  const extras = parts.slice(1)
  if (!dim.options.includes(primary)) return false
  if (extras.length && !dim.extra) return false
  return extras.every((x) => dim.extra?.options.includes(x) ?? false)
}
