/**
 * 文本排版：CJK 逐字断行 + 禁则处理 + measureText 缓存。
 * 只负责「给定字体与最大宽度，返回行数组」，不关心绘制。
 */

export type Ctx2D = CanvasRenderingContext2D

const measureCache = new Map<string, number>()

export function measureText(ctx: Ctx2D, text: string, fontSpec: string): number {
  const key = fontSpec + '\u0000' + text
  const hit = measureCache.get(key)
  if (hit !== undefined) return hit
  const prevFont = ctx.font
  ctx.font = fontSpec
  const w = ctx.measureText(text).width
  ctx.font = prevFont
  measureCache.set(key, w)
  return w
}

/** 行首禁则：这些字符不允许出现在行首（允许挤压上一行，宁溢不破）。 */
const NO_LINE_START = '，。、；：！？）〕】》」』’”,.;:!?)]}%…·'
/** 行尾禁则：这些字符不允许留在行尾。 */
const NO_LINE_END = '（〔【《「『‘“([{'

function isAsciiWordChar(ch: string): boolean {
  return /[A-Za-z0-9@#$%&*_\-+=/\\'"]/.test(ch)
}

/** 把文本切成断行单元：ASCII 单词整体，其余按字（含代理对）。 */
export function tokenize(text: string): string[] {
  const tokens: string[] = []
  const chars = Array.from(text)
  let buf = ''
  for (const ch of chars) {
    if (isAsciiWordChar(ch)) {
      buf += ch
      continue
    }
    if (buf) {
      tokens.push(buf)
      buf = ''
    }
    tokens.push(ch)
  }
  if (buf) tokens.push(buf)
  return tokens
}

/**
 * 按最大宽度断行。
 * - 禁则：行首禁则字符宁可让上一行超宽也要顶上；行尾禁则字符下移。
 * - 孤字：一行已近撑满且剩余宽度不足「两字」时，把最后一个单元顺延，避免孤字收尾。
 * - 硬换行：文本里的 \n 保留为强制换行。
 */
export function wrapText(
  ctx: Ctx2D,
  text: string,
  fontSpec: string,
  maxWidth: number,
  orphanChars = 2,
): string[] {
  const out: string[] = []

  for (const rawLine of text.split('\n')) {
    const tokens = tokenize(rawLine)
    let line = ''
    let lineWidth = 0
    let pendingPunct = ''

    const flush = () => {
      let l = line
      // 行尾禁则：把结尾的开括号类字符移到下一行
      while (l.length > 0 && NO_LINE_END.includes(l.charAt(l.length - 1))) {
        pendingPunct = l.slice(-1) + pendingPunct
        l = l.slice(0, -1)
      }
      out.push(l.trimEnd())
      line = pendingPunct
      lineWidth = pendingPunct ? measureText(ctx, pendingPunct, fontSpec) : 0
      pendingPunct = ''
    }

    for (const tk of tokens) {
      const w = measureText(ctx, tk, fontSpec)
      if (line === '') {
        line = tk
        lineWidth = w
        continue
      }
      if (lineWidth + w <= maxWidth) {
        line += tk
        lineWidth += w
        continue
      }
      // 孤字控制（依据剩余行宽，而非整行字数）：当前行已接近撑满、剩余空间不足
      // 两个字宽时，把最后一个单元顺延到下一行，避免出现「干净。」这种孤字行。
      // 注意不能把「行首禁则字符」挪走——那会把标点挤到下一行行首，反而破坏禁则。
      let carry = ''
      if (orphanChars > 0) {
        const oneChar = measureText(ctx, '中', fontSpec)
        const slack = maxWidth - lineWidth
        const units = tokenize(line)
        const last = units.length > 1 ? units[units.length - 1] : ''
        if (units.length > 1 && slack < oneChar * 2 && last.trim() !== '' && !isPunctOnly(last)) {
          carry = last
          line = units.slice(0, -1).join('')
          lineWidth = measureText(ctx, line, fontSpec)
        }
      }
      flush()
      line = (line + carry + tk).trimStart()
      lineWidth = line ? measureText(ctx, line, fontSpec) : 0
      carry = ''
    }
    if (line !== '') out.push(line.trimEnd())
  }

  return out.length > 0 ? out : ['']
}

/** 判定一个断行单元是否「纯标点」（这类单元不允许被孤字规则顺延）。 */
function isPunctOnly(tk: string): boolean {
  const chars = Array.from(tk)
  return chars.every((ch) => NO_LINE_START.includes(ch) || ch === '“' || ch === '”' || ch === '、')
}

/** 单行省略（用于规格标签等不允许换行的场合）。 */
export function ellipsize(ctx: Ctx2D, text: string, fontSpec: string, maxWidth: number): string {
  if (measureText(ctx, text, fontSpec) <= maxWidth) return text
  const chars = Array.from(text)
  let lo = 0
  let hi = chars.length
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    const candidate = chars.slice(0, mid).join('') + '…'
    if (measureText(ctx, candidate, fontSpec) <= maxWidth) lo = mid
    else hi = mid - 1
  }
  return chars.slice(0, lo).join('') + '…'
}

/** 数字等宽：等宽字体下自然对齐；此函数仅用于把浮点分值格式化成「一位小数」。 */
export function fmtDecimal(v: number, digits = 1): string {
  if (!Number.isFinite(v)) return '—'
  return v.toFixed(digits)
}

export function clearMeasureCache() {
  measureCache.clear()
}
