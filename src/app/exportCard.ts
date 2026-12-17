import { Capacitor, registerPlugin } from '@capacitor/core'
import { renderToCanvas } from '../render/draw'
import type { Palette, RatioKey } from '../render/tokens'
import type { CardModel } from '../render/types'

interface CardExportPlugin {
  save(o: { data: string; name: string }): Promise<{ path: string }>
  gallery(o: { data: string; name: string }): Promise<{ saved: boolean }>
  share(o: { path: string }): Promise<void>
}

const CardExport = registerPlugin<CardExportPlugin>('CardExport')

export type ExportedCard = { data: string; name: string; path?: string; gallery: boolean }

function stamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

export const isNative = () => Capacitor.getPlatform() !== 'web'

/** 渲染最终图（关掉占位文案）并落到缓存，返回可预览的 dataURL。 */
export async function prepareExport(
  model: CardModel,
  ratio: RatioKey,
  palette?: Palette,
): Promise<ExportedCard> {
  const { canvas } = await renderToCanvas({ ...model, placeholders: false }, ratio, { palette })
  const data = canvas.toDataURL('image/png')
  const name = `earcard-${stamp()}.png`
  if (!isNative()) return { data, name, gallery: false }
  const saved = await CardExport.save({ data, name })
  let gallery = false
  try {
    gallery = (await CardExport.gallery({ data, name })).saved
  } catch {
    // 相册写入失败时保留缓存文件，面板会给出重试入口
  }
  return { data, name, path: saved.path, gallery }
}

/** 写入系统相册（Pictures/earcard）。 */
export async function saveToGallery(exp: ExportedCard): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    download(exp)
    return true
  }
  const res = await CardExport.gallery({ data: exp.data, name: exp.name })
  return res.saved
}

/** 拉起系统分享面板。 */
export async function shareExport(exp: ExportedCard): Promise<void> {
  if (!Capacitor.isNativePlatform() || !exp.path) {
    download(exp)
    return
  }
  await CardExport.share({ path: exp.path })
}

export function download(exp: ExportedCard): void {
  const a = document.createElement('a')
  a.href = exp.data
  a.download = exp.name
  a.click()
}
