/**
 * 静默双语品牌预设词典：仅用于后台自动匹配用户手动填入的品牌，
 * 不会在未创建前预写入数据库或在品牌目录 / 推荐列表里展示。
 */
export interface BrandPreset {
  zhName: string
  enName: string
  aliases?: string[]
}

export const BRAND_PRESETS: readonly BrandPreset[] = [
  // 国产 HiFi / Chi-Fi
  { zhName: '水月雨', enName: 'Moondrop', aliases: ['水月雨科技'] },
  { zhName: '天使吉米', enName: 'TANCHJIM' },
  { zhName: '兴戈', enName: 'SIMGOT', aliases: ['兴戈科技'] },
  { zhName: '达音科', enName: 'DUNU' },
  { zhName: '软耳', enName: 'Softears' },
  { zhName: '星见夏空', enName: 'SeeAudio', aliases: ['See Audio'] },
  { zhName: '飞傲', enName: 'FiiO' },
  { zhName: '翡声', enName: 'JadeAudio', aliases: ['Jade Audio'] },
  { zhName: '山灵', enName: 'Shanling' },
  { zhName: '海贝', enName: 'HiBy', aliases: ['海贝音乐'] },
  { zhName: '凯音', enName: 'Cayin' },
  { zhName: '艾巴索', enName: 'iBasso' },
  { zhName: '乐图', enName: 'Lotoo' },
  { zhName: '乐彼', enName: 'Luxury & Precision', aliases: ['L&P'] },
  { zhName: '海菲曼', enName: 'HIFIMAN', aliases: ['男人家'] },
  { zhName: '七赫兹', enName: '7Hz', aliases: ['七赫兹声学'] },
  { zhName: '唐族', enName: 'TANGZU', aliases: ['唐族音频'] },
  { zhName: '弱水时砂', enName: 'Rose Technics', aliases: ['Roseselsa', '弱水'] },
  { zhName: '竹林鸟', enName: 'Zhulinniao' },
  { zhName: '宁梵', enName: 'NF Audio', aliases: ['NF ACOUS', '宁梵声学'] },
  { zhName: '铄耳', enName: 'LETSHUOER', aliases: ['Shuoer', '铄耳声学'] },
  { zhName: '锦瑟香也', enName: 'TFZ', aliases: ['SUPERTFZ'] },
  { zhName: '听宝', enName: 'Audiosense' },
  { zhName: '威泽', enName: 'Whizzer' },
  { zhName: '老人家', enName: 'Oriolus', aliases: ['老人家音频'] },
  { zhName: '飞朵', enName: 'Fidue' },
  { zhName: '阿思翠', enName: 'Astrotec' },
  { zhName: '余音', enName: 'Reecho' },
  { zhName: '奥思特锐', enName: 'OSTRY' },
  { zhName: '斯唯嘉', enName: 'SIVGA' },
  { zhName: '声迪', enName: 'Sendy Audio' },
  { zhName: '金平面', enName: 'GoldPlanar', aliases: ['Gold Planar'] },
  { zhName: '知音堂', enName: 'BQEYZ' },
  { zhName: '音可若瓦', enName: 'IKKO' },
  { zhName: '拓品', enName: 'TOPPING' },
  { zhName: '双木三林', enName: 'SMSL', aliases: ['S.M.S.L'] },
  { zhName: '歌诗德', enName: 'Gustard' },
  { zhName: '乾龙盛', enName: 'QLS' },
  { zhName: '享声', enName: 'Soundaware' },
  { zhName: '矩声', enName: 'Matrix Audio' },
  { zhName: '钰龙', enName: 'Yulong' },

  // 国际 HiFi / 监听 / 耳机品牌
  { zhName: '森海塞尔', enName: 'Sennheiser', aliases: ['森海'] },
  { zhName: '拜雅', enName: 'beyerdynamic', aliases: ['拜亚动力', '拜亚'] },
  { zhName: '铁三角', enName: 'Audio-Technica', aliases: ['Audio Technica', 'ATH'] },
  { zhName: '索尼', enName: 'Sony' },
  { zhName: '爱科技', enName: 'AKG' },
  { zhName: '舒尔', enName: 'Shure' },
  { zhName: '威士顿', enName: 'Westone', aliases: ['Westone Audio'] },
  { zhName: '音特美', enName: 'Etymotic', aliases: ['Etymotic Research'] },
  { zhName: '歌德', enName: 'Grado' },
  { zhName: '飞利浦', enName: 'Philips' },
  { zhName: '天龙', enName: 'Denon' },
  { zhName: '丰达', enName: 'Fostex' },
  { zhName: '杰伟世', enName: 'JVC' },
  { zhName: '雅马哈', enName: 'Yamaha' },
  { zhName: '松下', enName: 'Panasonic' },
  { zhName: '先锋', enName: 'Pioneer' },
  { zhName: '安桥', enName: 'Onkyo' },
  { zhName: '极致', enName: 'Ultrasone' },
  { zhName: '劲浪', enName: 'Focal', aliases: ['法国劲浪'] },
  { zhName: '奥蒂兹', enName: 'Audeze' },
  { zhName: '宝华韦健', enName: 'Bowers & Wilkins', aliases: ['B&W', '宝华'] },
  { zhName: '铂傲', enName: 'Bang & Olufsen', aliases: ['B&O'] },
  { zhName: '马歇尔', enName: 'Marshall' },
  { zhName: '博士', enName: 'Bose' },
  { zhName: '魔声', enName: 'Monster' },
  { zhName: '杰士', enName: 'Klipsch' },
  { zhName: '高斯', enName: 'Koss' },
  { zhName: '捷波朗', enName: 'Jabra' },
  { zhName: '缤特力', enName: 'Plantronics' },
  { zhName: '艾利和', enName: 'Astell&Kern', aliases: ['A&K', 'iriver'] },
  { zhName: '斯塔克斯', enName: 'STAX' },
  { zhName: '和弦', enName: 'Chord', aliases: ['Chord Electronics'] },
  { zhName: '悦尔法', enName: 'iFi', aliases: ['iFi Audio'] },
  { zhName: '独特旋律', enName: 'Unique Melody', aliases: ['UM'] },
  { zhName: '营火', enName: 'Campfire Audio', aliases: ['Campfire', '篝火', 'CFA'] },
  { zhName: '贵族', enName: 'Noble Audio', aliases: ['Noble'] },
  { zhName: '帝国', enName: 'Empire Ears' },
  { zhName: '梅泽', enName: 'Meze Audio', aliases: ['Meze', '魅惑'] },
  { zhName: '真力', enName: 'Genelec' },
  { zhName: '纽曼', enName: 'Neumann' },
  { zhName: '达尼', enName: 'DALI' },
  { zhName: '丹拿', enName: 'Dynaudio' },
  { zhName: '音珀', enName: 'EPOS' },

  // 消费电子 / 游戏外设 / 无线品牌
  { zhName: '罗技', enName: 'Logitech' },
  { zhName: '雷蛇', enName: 'Razer' },
  { zhName: '赛睿', enName: 'SteelSeries' },
  { zhName: '极度未知', enName: 'HyperX' },
  { zhName: '苹果', enName: 'Apple' },
  { zhName: '三星', enName: 'Samsung' },
  { zhName: '谷歌', enName: 'Google' },
  { zhName: '华为', enName: 'HUAWEI' },
  { zhName: '小米', enName: 'Xiaomi' },
  { zhName: '红米', enName: 'Redmi' },
  { zhName: '一加', enName: 'OnePlus' },
  { zhName: '真我', enName: 'realme' },
  { zhName: '荣耀', enName: 'HONOR' },
  { zhName: '魅族', enName: 'Meizu' },
  { zhName: '漫步者', enName: 'Edifier' },
  { zhName: '万魔', enName: '1MORE' },
  { zhName: '惠威', enName: 'HiVi' },
  { zhName: '声阔', enName: 'Soundcore' },
  { zhName: '韶音', enName: 'Shokz', aliases: ['AfterShokz'] },
  { zhName: '南卡', enName: 'NANK' },
  { zhName: '倍思', enName: 'Baseus' },
  { zhName: '泥炭', enName: 'SOUNDPEATS' },
  { zhName: '绿联', enName: 'UGREEN' },
  { zhName: '七彩虹', enName: 'Colorful' },
]

function normalizeKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function getPresetMatchKeys(preset: BrandPreset): Set<string> {
  const keys = new Set<string>()
  const add = (v?: string) => {
    const norm = normalizeKey(v ?? '')
    if (norm) keys.add(norm)
  }
  const zh = preset.zhName.trim()
  const en = preset.enName.trim()
  add(zh)
  add(en)
  if (zh && en) {
    add(`${zh} ${en}`)
    add(`${en} ${zh}`)
    add(`${zh}/${en}`)
    add(`${en}/${zh}`)
  }
  for (const alias of preset.aliases ?? []) {
    add(alias)
  }
  return keys
}

const PRESET_BY_KEY = new Map<string, BrandPreset>()
for (const preset of BRAND_PRESETS) {
  for (const key of getPresetMatchKeys(preset)) {
    if (!PRESET_BY_KEY.has(key)) {
      PRESET_BY_KEY.set(key, preset)
    }
  }
}

export function findBrandPreset(rawInput?: string): BrandPreset | undefined {
  const norm = normalizeKey(rawInput ?? '')
  if (!norm) return undefined
  const direct = PRESET_BY_KEY.get(norm)
  if (direct) return direct
  const slashNorm = normalizeKey(norm.replace(/\s*[/／]\s*/g, ' '))
  return PRESET_BY_KEY.get(slashNorm)
}
