import { Capacitor, registerPlugin } from '@capacitor/core'
import type { DerivedShellTheme, ShellToneId } from './shellTone'

interface AppIconPlugin {
  setTone(options: { tone: ShellToneId }): Promise<{ queued: boolean; tone: ShellToneId }>
}

const AppIcon = registerPlugin<AppIconPlugin>('AppIcon')

let lastSentTone: ShellToneId | null = null

/** 通知 Android 原生端排队切换桌面图标；Web 端直接跳过。 */
export function syncNativeAppIcon(tone: ShellToneId): void {
  if (Capacitor.getPlatform() === 'web') return
  if (lastSentTone === tone) return
  lastSentTone = tone
  void AppIcon.setTone({ tone }).catch(() => undefined)
}

let lastFaviconKey = ''

/** Web 端浏览器页签图标跟随当前主题实时换色。 */
export function updateWebFavicon(derived: DerivedShellTheme): void {
  if (typeof document === 'undefined') return
  const stackFill = derived.isDark ? derived.ink3 : derived.ink
  const key = `${derived.bg}|${derived.surface}|${derived.ink}|${derived.accent}|${derived.ink3}`
  if (key === lastFaviconKey) return
  lastFaviconKey = key

  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (!link) return

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72" fill="none">` +
    `<rect x="18" y="18" width="72" height="72" rx="18" fill="${derived.bg}"/>` +
    `<rect x="30.6" y="33" width="36" height="42" rx="5.2" transform="rotate(-19 48.6 54)" fill="${stackFill}" stroke="${derived.bg}" stroke-width="2.2"/>` +
    `<rect x="32.4" y="31.25" width="38" height="45.5" rx="5.5" transform="rotate(-9.5 51.4 54)" fill="${stackFill}" stroke="${derived.bg}" stroke-width="2.2"/>` +
    `<rect x="35.8" y="29" width="41" height="50" rx="6" fill="${derived.bg}" stroke="${derived.bg}" stroke-width="4.4"/>` +
    `<rect x="35.8" y="29" width="41" height="50" rx="6" fill="${derived.surface}" stroke="${derived.ink}" stroke-width="2.4"/>` +
    `<path d="M43.4 43.2C43.4 37.6 53.2 37.4 53.2 43.4C53.2 47.2 49.8 48.2 49.2 51C48.7 53.3 49.6 55.8 46.8 57C44.6 57.8 42.8 56.2 42.9 53.8" stroke="${derived.ink}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<path d="M46.3 43.5C46.5 41 50 41.2 49.8 44C49.7 45.6 48 46.5 47.4 48.2" stroke="${derived.ink}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>` +
    `<circle cx="69.3" cy="36.2" r="2.5" fill="${derived.accent}"/>` +
    `<rect x="57.8" y="49.8" width="2.7" height="6.6" rx="1.35" fill="${derived.accent}"/>` +
    `<rect x="62.3" y="46.2" width="2.7" height="10.2" rx="1.35" fill="${derived.accent}"/>` +
    `<rect x="66.8" y="42.2" width="2.7" height="14.2" rx="1.35" fill="${derived.accent}"/>` +
    `<line x1="42.8" y1="64.2" x2="64" y2="64.2" stroke="${derived.ink3}" stroke-width="2.5" stroke-linecap="round"/>` +
    `<line x1="42.8" y1="69.8" x2="58.6" y2="69.8" stroke="${derived.ink3}" stroke-width="2.5" stroke-linecap="round"/>` +
    `</svg>`

  link.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
