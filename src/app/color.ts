/**
 * 封面主色 → OKLCH 主色聚簇 → tonal palette
 *
 * 为什么不用 HSL：HSL 的 S/L 与感知亮度不一致，十几个色相段在高亮区域会互相"糊"成
 * 同一片浅色调。这里换到 OKLab/OKLCH（感知均匀），并按色相聚簇取"众数"而不是平均，
 * 再按 Material 式的 tonal palette 生成容器色/文字色/强调色，卡片之间才有可辨识差异。
 */

export type Tone = {
  /** 种子色相（OKLCH h，度） */
  h: number
  /** 种子色度（OKLCH c，0–0.4，已做 sRGB 色域裁切） */
  c: number
  /** 种子亮度（OKLCH L，0–1） */
  l: number
  dark: boolean
  bar: string
  text: string
  accent: string
}

/* ---------- sRGB ⇄ OKLab ---------- */

function toLinear(c: number) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function fromLinear(c: number) {
  const v = c <= 0.00304 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055
  return Math.min(1, Math.max(0, v))
}

function srgbToOklab(r: number, g: number, b: number) {
  const lr = toLinear(r)
  const lg = toLinear(g)
  const lb = toLinear(b)

  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb

  const l3 = Math.cbrt(l)
  const m3 = Math.cbrt(m)
  const s3 = Math.cbrt(s)

  return {
    L: 0.2104542553 * l3 + 0.793617785 * m3 - 0.0040720468 * s3,
    a: 1.9779984951 * l3 - 2.428592205 * m3 + 0.4505937099 * s3,
    b: 0.0259040371 * l3 + 0.7827717662 * m3 - 0.808675766 * s3,
  }
}

function oklabToLinear(L: number, a: number, b: number) {
  const l3 = L + 0.3963377774 * a + 0.2158037573 * b
  const m3 = L - 0.1055613458 * a - 0.0638541728 * b
  const s3 = L - 0.0894841775 * a - 1.291485548 * b

  const l = l3 * l3 * l3
  const m = m3 * m3 * m3
  const s = s3 * s3 * s3

  return {
    r: 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    g: -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    b: -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  }
}

/** OKLCH → CSS hex；超出 sRGB 时逐步降 chroma 以逼近色域 */
export function oklchToHex(L: number, C: number, h: number): string {
  const hr = (h * Math.PI) / 180
  let c = C
  for (let i = 0; i < 40; i++) {
    const a = c * Math.cos(hr)
    const b = c * Math.sin(hr)
    const rgb = oklabToLinear(L, a, b)
    if (rgb.r >= -0.001 && rgb.r <= 1.001 && rgb.g >= -0.001 && rgb.g <= 1.001 && rgb.b >= -0.001 && rgb.b <= 1.001) {
      const to = (v: number) =>
        Math.round(fromLinear(Math.min(1, Math.max(0, v))) * 255)
          .toString(16)
          .padStart(2, '0')
      return `#${to(rgb.r)}${to(rgb.g)}${to(rgb.b)}`
    }
    c *= 0.94
  }
  const g = Math.round(fromLinear(L) * 255)
    .toString(16)
    .padStart(2, '0')
  return `#${g}${g}${g}`
}

/** OKLCH → rgba()，用于信息条半透明渐变 */
function oklchToRgba(L: number, C: number, h: number, alpha: number): string {
  const hex = oklchToHex(L, C, h)
  const r = parseInt(hex.slice(1, 3), 16)
  const g = parseInt(hex.slice(3, 5), 16)
  const b = parseInt(hex.slice(5, 7), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/* ---------- 主色聚簇 ---------- */

type Sample = { h: number; c: number; l: number; w: number }

/** 色相分桶（18 桶 = 20°），桶内按 chroma 加权，取最大桶后按色度加权平均 */
function cluster(samples: Sample[]): { h: number; c: number; l: number } | null {
  const BINS = 18
  const bins = new Array(BINS).fill(0)
  for (const s of samples) {
    const i = Math.floor((s.h / 360) * BINS) % BINS
    bins[i] += 1
  }
  // 用相邻桶做平滑，避免边界抖动
  let best = 0
  let bestScore = -1
  for (let i = 0; i < BINS; i++) {
    const score = bins[i] * 0.5 + bins[(i + 1) % BINS] * 0.3 + bins[(i + BINS - 1) % BINS] * 0.2
    if (score > bestScore) {
      bestScore = score
      best = i
    }
  }
  const center = (best + 0.5) * (360 / BINS)
  const picked = samples.filter((s) => {
    const d = Math.abs(((s.h - center + 540) % 360) - 180)
    return d <= 180 - 360 / BINS + 12
  })
  if (!picked.length) return null

  // 色相按向量平均（避免 0/360 环绕问题），再向参与度高的部分加权
  let sx = 0
  let sy = 0
  let sw = 0
  let sl = 0
  for (const s of picked) {
    const rad = (s.h * Math.PI) / 180
    const w = Math.max(0.05, s.c) // 灰像素几乎不参与方向
    sx += Math.cos(rad) * w
    sy += Math.sin(rad) * w
    sw += w
    sl += s.l
  }
  if (sw === 0) return null
  const h = ((Math.atan2(sy, sx) * 180) / Math.PI + 360) % 360
  const c = picked.reduce((acc, s) => acc + s.c, 0) / picked.length
  const l = sl / picked.length
  return { h, c, l }
}

/* ---------- 公开 API ---------- */

/**
 * 从封面图取主色：缩小到 32×32、剔除近黑/近白/透明像素，OKLCH 空间聚簇。
 * 失败或无封面时返回 null（调用方退化到中性渐变）。
 */
export function coverTone(url?: string): Promise<Tone | null> {
  if (!url) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.onload = () => {
      try {
        const N = 32
        const canvas = document.createElement('canvas')
        canvas.width = N
        canvas.height = N
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) return resolve(null)
        ctx.drawImage(img, 0, 0, N, N)
        const { data } = ctx.getImageData(0, 0, N, N)

        const samples: Sample[] = []
        for (let i = 0; i < data.length; i += 4) {
          const a = data[i + 3]
          if (a < 128) continue
          const r = data[i]
          const g = data[i + 1]
          const b = data[i + 2]
          const lab = srgbToOklab(r / 255, g / 255, b / 255)
          if (lab.L < 0.12 || lab.L > 0.96) continue // 近黑/近白不参与
          const c = Math.hypot(lab.a, lab.b)
          if (c < 0.015) continue // 灰也剔除，避免把整图拉灰
          samples.push({ h: (Math.atan2(lab.b, lab.a) * 180) / Math.PI + 360, c, l: lab.L, w: 1 })
        }
        if (!samples.length) return resolve(null)

        const seed = cluster(samples)
        if (!seed) return resolve(null)

        const dark = seed.l < 0.68
        resolve(buildTone(seed.h, seed.c, seed.l, dark))
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = url
  })
}

/** 用种子色相/色度/亮度生成 Material 式 tonal palette 中实际用到的几档 */
function buildTone(h: number, c: number, l: number, dark: boolean): Tone {
  const chroma = Math.min(0.18, Math.max(0.03, c * 1.45))
  // 关键：容器色的亮度由种子亮度线性派生（而不是固定两档），
  // 这样同色相但明暗不同的封面也能拉开差距
  const containerL = dark
    ? Math.min(0.46, Math.max(0.14, 0.06 + 0.62 * l))
    : Math.min(0.99, Math.max(0.9, 0.9 + 0.12 * l))
  const onL = dark ? 0.95 : 0.24
  const accentL = dark ? Math.min(0.86, Math.max(0.62, 0.62 + 0.45 * (1 - l))) : Math.min(0.7, Math.max(0.42, 0.66 - 0.3 * l))

  const container = { L: containerL, C: Math.min(chroma * (dark ? 0.7 : 0.55), 0.06) }
  const onContainer = { L: onL, C: Math.min(chroma, 0.07) }
  const accent = { L: accentL, C: Math.min(chroma, 0.14) }

  const bar = dark
    ? `linear-gradient(to top, ${oklchToRgba(container.L, container.C, h, 0.92)}, ${oklchToRgba(
        container.L + 0.08,
        container.C,
        h,
        0.52,
      )})`
    : `linear-gradient(to top, ${oklchToRgba(container.L, container.C, h, 0.94)}, ${oklchToRgba(
        Math.min(0.995, container.L + 0.03),
        container.C,
        h,
        0.6,
      )})`

  return {
    h,
    c: chroma,
    l,
    dark,
    bar,
    text: oklchToHex(onContainer.L, onContainer.C, h),
    accent: oklchToHex(accent.L, accent.C, h),
  }
}

/** 统一的对外包装：null 退化到中性灰蓝 */
export function toneStyle(t: Tone | null) {
  if (!t) return { bar: 'rgba(20,24,36,.55)', text: '#ffffff', accent: '#cfd8ef' }
  return { bar: t.bar, text: t.text, accent: t.accent }
}
