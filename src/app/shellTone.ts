import { useEffect, useState } from 'react'
import { PALETTES, type Palette } from '../render/tokens'
import { syncNativeAppIcon, updateWebFavicon } from './nativeAppIcon'

export type ShellToneId =
  | 'ivory-vermilion'
  | 'studio-red'
  | 'stone-red'
  | 'stone-amber'
  | 'studio-dark'
  | 'vinyl-teal'

export type ShellThemeId = ShellToneId | 'custom'

export interface ShellTonePreset {
  id: ShellToneId
  label: string
  bgSwatch: string
  accentSwatch: string
}

export interface ShellThemeSpec {
  id: ShellThemeId
  bg: string
  accent: string
  surfaceOverride?: string
  inkOverride?: string
  syncCanvas: boolean
}

export interface SavedCustomPreset {
  bg: string
  accent: string
  surfaceOverride?: string
  inkOverride?: string
  syncCanvas: boolean
}

export interface DerivedShellTheme {
  isDark: boolean
  bg: string
  headBg: string
  surface: string
  surface2: string
  lightPressed: string
  ink: string
  ink2: string
  ink3: string
  line: string
  hairline: string
  accent: string
  accentHover: string
  accentSoft: string
  accentBorder: string
  ctaBg: string
  ctaText: string
  scrimBg: string
  scrimText: string
  scrimSubText: string
  scrimBorder: string
  scrimChipBg: string
  cardShadow: string
}

export const SHELL_TONES: ShellTonePreset[] = [
  {
    id: 'ivory-vermilion',
    label: '米白',
    bgSwatch: '#FAF6EE',
    accentSwatch: '#C92A1D',
  },
  {
    id: 'studio-red',
    label: '浅灰',
    bgSwatch: '#F3F3F1',
    accentSwatch: '#D71921',
  },
  {
    id: 'stone-red',
    label: '暖灰',
    bgSwatch: '#ECEAE4',
    accentSwatch: '#D71921',
  },
  {
    id: 'stone-amber',
    label: '暖棕',
    bgSwatch: '#ECEAE4',
    accentSwatch: '#9A621C',
  },
  {
    id: 'studio-dark',
    label: '暗黑',
    bgSwatch: '#17181B',
    accentSwatch: '#FF3B30',
  },
  {
    id: 'vinyl-teal',
    label: '墨绿',
    bgSwatch: '#141B1A',
    accentSwatch: '#2BB69B',
  },
]

export const BG_QUICK_SWATCHES = ['#FAF6EE', '#F3F3F1', '#ECEAE4', '#EDF2F0', '#17181B', '#141B1A']
export const ACCENT_QUICK_SWATCHES = ['#C92A1D', '#D71921', '#9A621C', '#2BB69B', '#2E5BFF', '#D97706']

const LEGACY_TONE_KEY = 'earcard.shellTone.v1'
const THEME_STORAGE_KEY = 'earcard.shellTheme.v2'
const CUSTOM_PRESET_KEY = 'earcard.shellTheme.custom.v1'

const DEFAULT_TONE: ShellToneId = 'ivory-vermilion'
const DEFAULT_SPEC: ShellThemeSpec = {
  id: DEFAULT_TONE,
  bg: '#FAF6EE',
  accent: '#C92A1D',
  syncCanvas: true,
}

function isShellToneId(value: string | null | undefined): value is ShellToneId {
  return SHELL_TONES.some((t) => t.id === value)
}

export function normalizeHex(raw: string, fallback: string): string {
  const s = raw.trim()
  const hex = s.startsWith('#') ? s.slice(1) : s
  if (/^[0-9a-fA-F]{6}$/.test(hex)) return `#${hex.toUpperCase()}`
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    return `#${hex
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase()}`
  }
  return fallback
}

export function isFullHex(raw: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(raw.trim())
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex, '#FAF6EE').slice(1)
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

export function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)))
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  )
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function mixHex(a: string, b: string, weightB: number): string {
  const [ar, ag, ab] = hexToRgb(a)
  const [br, bg, bb] = hexToRgb(b)
  const w = Math.max(0, Math.min(1, weightB))
  return rgbToHex(ar + (br - ar) * w, ag + (bg - ag) * w, ab + (bb - ab) * w)
}

export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function presetToSpec(id: ShellToneId, syncCanvas = true): ShellThemeSpec {
  const preset = SHELL_TONES.find((t) => t.id === id) ?? SHELL_TONES[0]
  return {
    id: preset.id,
    bg: preset.bgSwatch,
    accent: preset.accentSwatch,
    syncCanvas,
  }
}

export function deriveShellTheme(spec: ShellThemeSpec): DerivedShellTheme {
  const bg = normalizeHex(spec.bg, DEFAULT_SPEC.bg)
  const accent = normalizeHex(spec.accent, DEFAULT_SPEC.accent)
  const bgLum = relativeLuminance(bg)
  const isDark = bgLum < 0.32

  const autoSurface = isDark
    ? mixHex(bg, '#FFFFFF', 0.07)
    : bgLum > 0.94
      ? '#FFFFFF'
      : mixHex(bg, '#FFFFFF', 0.62)

  const surface = spec.surfaceOverride ? normalizeHex(spec.surfaceOverride, autoSurface) : autoSurface
  const surfaceLum = relativeLuminance(surface)
  const surfaceDark = surfaceLum < 0.35

  const autoInk = surfaceDark ? '#F2F0EC' : mixHex(bg, '#141413', 0.92)
  const ink = spec.inkOverride ? normalizeHex(spec.inkOverride, autoInk) : autoInk

  const ink2 = mixHex(ink, surface, 0.38)
  const ink3 = mixHex(ink, surface, 0.58)
  const surface2 = isDark ? mixHex(bg, '#FFFFFF', 0.12) : mixHex(bg, '#000000', 0.05)
  const lightPressed = isDark ? mixHex(bg, '#FFFFFF', 0.18) : mixHex(bg, '#000000', 0.09)
  const line = rgba(ink, isDark ? 0.16 : 0.13)
  const hairline = rgba(ink, isDark ? 0.10 : 0.09)

  const ctaBg = isDark ? mixHex(bg, '#FFFFFF', 0.92) : mixHex(ink, '#161614', 0.5)
  const ctaText = relativeLuminance(ctaBg) < 0.4 ? '#FAF8F4' : '#141413'
  const accentHover = isDark ? mixHex(accent, '#FFFFFF', 0.14) : mixHex(accent, '#000000', 0.12)

  const scrimBase = isDark ? mixHex(bg, '#0E0F11', 0.55) : mixHex(ink, '#1A1917', 0.35)
  const scrimBg = rgba(scrimBase, isDark ? 0.86 : 0.84)

  return {
    isDark,
    bg,
    headBg: rgba(bg, 0.92),
    surface,
    surface2,
    lightPressed,
    ink,
    ink2,
    ink3,
    line,
    hairline,
    accent,
    accentHover,
    accentSoft: rgba(accent, isDark ? 0.18 : 0.1),
    accentBorder: rgba(accent, 0.45),
    ctaBg,
    ctaText,
    scrimBg,
    scrimText: '#FBF9F5',
    scrimSubText: 'rgba(251, 249, 245, 0.72)',
    scrimBorder: 'rgba(251, 249, 245, 0.22)',
    scrimChipBg: 'rgba(251, 249, 245, 0.10)',
    cardShadow: isDark ? '0 10px 26px rgba(0, 0, 0, 0.35)' : '0 2px 10px rgba(20, 20, 18, 0.04)',
  }
}

export function deriveCanvasPalette(t: DerivedShellTheme): Palette {
  const base = t.isDark ? PALETTES.dark : PALETTES.light
  return {
    ...base,
    bg: t.bg,
    textPrimary: t.ink,
    textLabel: t.ink2,
    textValue: t.ink,
    accent: t.accent,
    radarStroke: t.accent,
    radarFill: rgba(t.accent, t.isDark ? 0.18 : 0.1),
    dotOuter: t.accent,
    dotInner: t.bg,
    gold: t.ink,
    pillBg: rgba(t.ink, t.isDark ? 0.1 : 0.06),
    pillText: t.ink2,
    divider: rgba(t.ink, t.isDark ? 0.2 : 0.16),
    hairline: rgba(t.ink, t.isDark ? 0.11 : 0.09),
    radarGrid: rgba(t.ink, t.isDark ? 0.16 : 0.1),
    radarAxis: rgba(t.ink, t.isDark ? 0.26 : 0.2),
    avatarPlaceholder: t.surface2,
    placeholderStroke: rgba(t.ink, 0.22),
    placeholderFill: rgba(t.ink, 0.04),
  }
}

export function loadSavedCustomPreset(): SavedCustomPreset | null {
  try {
    const raw = localStorage.getItem(CUSTOM_PRESET_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedCustomPreset>
    if (!parsed || typeof parsed.bg !== 'string' || typeof parsed.accent !== 'string') return null
    return {
      bg: normalizeHex(parsed.bg, DEFAULT_SPEC.bg),
      accent: normalizeHex(parsed.accent, DEFAULT_SPEC.accent),
      surfaceOverride:
        typeof parsed.surfaceOverride === 'string' && parsed.surfaceOverride
          ? normalizeHex(parsed.surfaceOverride, DEFAULT_SPEC.bg)
          : undefined,
      inkOverride:
        typeof parsed.inkOverride === 'string' && parsed.inkOverride
          ? normalizeHex(parsed.inkOverride, '#141413')
          : undefined,
      syncCanvas: parsed.syncCanvas !== false,
    }
  } catch {
    return null
  }
}

export function saveCustomPreset(preset: SavedCustomPreset): void {
  try {
    localStorage.setItem(CUSTOM_PRESET_KEY, JSON.stringify(preset))
  } catch {
    /* 存储不可用时仅即时生效 */
  }
}

export function getShellTheme(): ShellThemeSpec {
  try {
    const raw = localStorage.getItem(THEME_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ShellThemeSpec>
      if (parsed && typeof parsed.bg === 'string' && typeof parsed.accent === 'string') {
        const id: ShellThemeId =
          parsed.id === 'custom' || isShellToneId(parsed.id) ? parsed.id : 'custom'
        return {
          id,
          bg: normalizeHex(parsed.bg, DEFAULT_SPEC.bg),
          accent: normalizeHex(parsed.accent, DEFAULT_SPEC.accent),
          surfaceOverride:
            typeof parsed.surfaceOverride === 'string' && parsed.surfaceOverride
              ? normalizeHex(parsed.surfaceOverride, '#FFFFFF')
              : undefined,
          inkOverride:
            typeof parsed.inkOverride === 'string' && parsed.inkOverride
              ? normalizeHex(parsed.inkOverride, '#141413')
              : undefined,
          syncCanvas: parsed.syncCanvas !== false,
        }
      }
    }
    const legacy = localStorage.getItem(LEGACY_TONE_KEY)
    if (isShellToneId(legacy)) {
      return presetToSpec(legacy, true)
    }
  } catch {
    /* 存储不可用时回退默认主题 */
  }
  return { ...DEFAULT_SPEC }
}

const listeners = new Set<() => void>()

function emitThemeChange() {
  for (const fn of listeners) fn()
}

export function subscribeShellTheme(fn: () => void): () => void {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

export function resolveIconTone(spec: ShellThemeSpec): ShellToneId {
  if (isShellToneId(spec.id)) return spec.id
  const isDark = deriveShellTheme(spec).isDark
  const candidates = SHELL_TONES.filter((t) => (relativeLuminance(t.bgSwatch) < 0.32) === isDark)
  const pool = candidates.length ? candidates : SHELL_TONES
  const [bgR, bgG, bgB] = hexToRgb(normalizeHex(spec.bg, DEFAULT_SPEC.bg))
  const [acR, acG, acB] = hexToRgb(normalizeHex(spec.accent, DEFAULT_SPEC.accent))

  let best = pool[0]
  let bestScore = Infinity
  for (const tone of pool) {
    const [tbR, tbG, tbB] = hexToRgb(tone.bgSwatch)
    const [taR, taG, taB] = hexToRgb(tone.accentSwatch)
    const bgDistSq = (bgR - tbR) ** 2 + (bgG - tbG) ** 2 + (bgB - tbB) ** 2
    const acDistSq = (acR - taR) ** 2 + (acG - taG) ** 2 + (acB - taB) ** 2
    const score = 2 * acDistSq + bgDistSq
    if (score < bestScore) {
      bestScore = score
      best = tone
    }
  }
  return best.id
}

export function applyShellTheme(spec: ShellThemeSpec): DerivedShellTheme {
  const derived = deriveShellTheme(spec)
  syncNativeAppIcon(resolveIconTone(spec))
  if (typeof document === 'undefined') return derived
  updateWebFavicon(derived)
  const root = document.documentElement
  root.dataset.shellTone = spec.id
  root.dataset.shellDark = derived.isDark ? '1' : '0'
  const s = root.style
  s.setProperty('--concrete', derived.bg)
  s.setProperty('--paper', derived.bg)
  s.setProperty('--paper-lit', derived.surface)
  s.setProperty('--iron', derived.ink)
  s.setProperty('--signal', derived.accent)
  s.setProperty('--signal-hover', derived.accentHover)
  s.setProperty('--signal-soft', derived.accentSoft)
  s.setProperty('--signal-border-hover', derived.accentBorder)
  s.setProperty('--hairline', derived.hairline)
  s.setProperty('--ink-2', derived.ink2)
  s.setProperty('--ink-3', derived.ink3)
  s.setProperty('--ui-graphite', derived.ink)
  s.setProperty('--ui-secondary', derived.ink2)
  s.setProperty('--ui-light-surface', derived.surface)
  s.setProperty('--ui-light-pressed', derived.lightPressed)
  s.setProperty('--ui-surface-2', derived.surface2)
  s.setProperty('--lib-head-bg', derived.headBg)
  s.setProperty('--lib-line', derived.line)
  s.setProperty('--lib-cta-bg', derived.ctaBg)
  s.setProperty('--lib-cta-text', derived.ctaText)
  s.setProperty('--lib-card-shadow', derived.cardShadow)
  s.setProperty('--scrim-bg', derived.scrimBg)
  s.setProperty('--scrim-text', derived.scrimText)
  s.setProperty('--scrim-sub', derived.scrimSubText)
  s.setProperty('--scrim-border', derived.scrimBorder)
  s.setProperty('--scrim-chip-bg', derived.scrimChipBg)
  return derived
}

export function setShellTheme(spec: ShellThemeSpec): void {
  const clean: ShellThemeSpec = {
    ...spec,
    bg: normalizeHex(spec.bg, DEFAULT_SPEC.bg),
    accent: normalizeHex(spec.accent, DEFAULT_SPEC.accent),
    surfaceOverride: spec.surfaceOverride ? normalizeHex(spec.surfaceOverride, '#FFFFFF') : undefined,
    inkOverride: spec.inkOverride ? normalizeHex(spec.inkOverride, '#141413') : undefined,
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(clean))
    localStorage.setItem(LEGACY_TONE_KEY, clean.id)
  } catch {
    /* 存储不可用时仅即时应用 */
  }
  applyShellTheme(clean)
  emitThemeChange()
}

export function selectShellTone(id: ShellToneId): void {
  setShellTheme(presetToSpec(id, true))
}

export function resetShellTheme(): void {
  setShellTheme({ ...DEFAULT_SPEC })
}

export function getActiveCanvasPalette(spec: ShellThemeSpec = getShellTheme()): Palette | undefined {
  if (!spec.syncCanvas) return undefined
  return deriveCanvasPalette(deriveShellTheme(spec))
}

export function getShellTone(): ShellThemeId {
  return getShellTheme().id
}

export function applyShellTone(tone: ShellThemeId): void {
  const cur = getShellTheme()
  if (isShellToneId(tone)) {
    applyShellTheme(presetToSpec(tone, cur.syncCanvas))
  } else {
    applyShellTheme(cur)
  }
}

export function setShellTone(tone: ShellToneId): void {
  selectShellTone(tone)
}

export function useShellTheme() {
  const [spec, setSpecState] = useState<ShellThemeSpec>(() => getShellTheme())
  const [savedCustom, setSavedCustom] = useState<SavedCustomPreset | null>(() => loadSavedCustomPreset())

  useEffect(() => {
    const sync = () => {
      setSpecState(getShellTheme())
      setSavedCustom(loadSavedCustomPreset())
    }
    const unsub = subscribeShellTheme(sync)
    window.addEventListener('storage', sync)
    return () => {
      unsub()
      window.removeEventListener('storage', sync)
    }
  }, [])

  const derived = deriveShellTheme(spec)
  const canvasPalette = spec.syncCanvas ? deriveCanvasPalette(derived) : undefined

  const setSpec = (updater: ShellThemeSpec | ((cur: ShellThemeSpec) => ShellThemeSpec)) => {
    const next = typeof updater === 'function' ? updater(getShellTheme()) : updater
    setShellTheme(next)
  }

  const selectPreset = (id: ShellToneId) => {
    selectShellTone(id)
  }

  const saveCurrentAsCustom = () => {
    const cur = getShellTheme()
    const payload: SavedCustomPreset = {
      bg: cur.bg,
      accent: cur.accent,
      surfaceOverride: cur.surfaceOverride,
      inkOverride: cur.inkOverride,
      syncCanvas: cur.syncCanvas,
    }
    saveCustomPreset(payload)
    setSavedCustom(payload)
    emitThemeChange()
  }

  const applySavedCustom = () => {
    const saved = loadSavedCustomPreset()
    if (!saved) return
    setShellTheme({
      id: 'custom',
      bg: saved.bg,
      accent: saved.accent,
      surfaceOverride: saved.surfaceOverride,
      inkOverride: saved.inkOverride,
      syncCanvas: true,
    })
  }

  const reset = () => {
    resetShellTheme()
  }

  return {
    spec,
    derived,
    canvasPalette,
    savedCustom,
    setSpec,
    selectPreset,
    saveCurrentAsCustom,
    applySavedCustom,
    reset,
  }
}
