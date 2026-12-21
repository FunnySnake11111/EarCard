import { missingMediaIds } from './missingMedia'
import { Capacitor, registerPlugin } from '@capacitor/core'
import {
  INLINE_SVG_LIMIT,
  blobToDataUrl,
  dataUrlToBlob,
  extToMime,
  hashBlob,
  isRasterDataUrl,
  mimeToExt,
} from './media'
import { isOnboardingDone, markOnboardingDone } from './onboarding'
import {
  getShellTheme,
  loadSavedCustomPreset,
  saveCustomPreset,
  setShellTheme,
  type SavedCustomPreset,
  type ShellThemeSpec,
} from './shellTone'
import {
  exportAllStoreDataSafe,
  getActiveReviewerId,
  getLibraryViewMode,
  importAllStoreDataSafe,
  setActiveReviewerId,
  setLibraryViewMode,
  type BrandRecord,
  type CardRecord,
  type HeadphoneRecord,
  type ImportCounts,
  type LibraryViewMode,
  type MediaRecord,
  type ReviewerRecord,
  type StoredDraftValue,
} from './store'
import { crc32, createZipBlob, readZipEntries, type ZipEntryInput } from './zip'

interface NativeBackupPlugin {
  beginWrite(o: { name: string }): Promise<{ path: string }>
  appendChunk(o: { path: string; data: string }): Promise<{ written: number }>
  saveToDevice(o: { path: string; name: string }): Promise<{ saved: boolean; cancelled?: boolean; uri?: string }>
  shareBackup(o: { path: string }): Promise<void>
}

const BackupPlugin = registerPlugin<NativeBackupPlugin>('BackupPlugin')

export const isBackupNative = () => Capacitor.getPlatform() !== 'web'
export const BACKUP_FORMAT = 'earcard-backup'
export const BACKUP_SCHEMA_VERSION = 1
export const BACKUP_APP_VERSION = '1.0.4'

export interface BackupStats {
  cards: number
  trash: number
  reviewers: number
  brands: number
  headphones: number
  drafts: number
  mediaCount: number
  mediaBytes: number
  hasTheme: boolean
}

export interface BackupMediaIndexItem {
  id: string
  path: string
  mime: string
  size: number
}

export interface BackupSettings {
  shellTheme?: ShellThemeSpec
  savedCustomPreset?: SavedCustomPreset | null
  activeReviewerId?: string
  libraryViewMode?: LibraryViewMode
  onboardingDone?: boolean
}

export interface BackupManifestV1 {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_SCHEMA_VERSION
  appVersion: string
  exportedAt: number
  stats: BackupStats
  mediaIndex: BackupMediaIndexItem[]
  cards: CardRecord[]
  reviewers: ReviewerRecord[]
  brands: BrandRecord[]
  headphones: HeadphoneRecord[]
  drafts: { key: string; value: StoredDraftValue }[]
  settings: BackupSettings
}

export interface ParsedBackup {
  filename: string
  fileSize: number
  manifest: BackupManifestV1
  mediaRecords: MediaRecord[]
  missingMediaCount: number
}

export interface RestoreResult {
  mode: 'merge' | 'overwrite'
  counts: ImportCounts
  appliedSettings: boolean
}

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8')

function stamp(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step))
  }
  return btoa(binary)
}

/** 打包全部数据库 + 设置为标准 .earcard.zip（自动将遗留内嵌大图抽离至 media/ 目录）。 */
export async function createBackupArchive(
  onProgress?: (stage: string, pct: number) => void,
): Promise<{ blob: Blob; filename: string; stats: BackupStats }> {
  onProgress?.('正在读取本机数据…', 10)
  const raw = await exportAllStoreDataSafe()

  const mediaMap = new Map<string, MediaRecord>()
  for (const m of raw.media) {
    mediaMap.set(m.id, m)
  }

  // 对尚未迁移的旧卡内嵌光栅大图做抽离，保证备份结构统一且体积可控
  const cleanCards: CardRecord[] = []
  const totalCards = Math.max(1, raw.cards.length)
  for (let i = 0; i < raw.cards.length; i++) {
    const c = raw.cards[i]
    const rawUrl = (c.model.coverUrl || '').trim()
    if (!c.coverMediaId && rawUrl && isRasterDataUrl(rawUrl) && rawUrl.length > INLINE_SVG_LIMIT) {
      try {
        const blob = dataUrlToBlob(rawUrl)
        const id = await hashBlob(blob)
        if (!mediaMap.has(id)) {
          mediaMap.set(id, { id, blob, mime: blob.type || 'image/jpeg', createdAt: c.updatedAt || Date.now() })
        }
        cleanCards.push({
          ...c,
          coverMediaId: id,
          coverThumb: c.coverThumb || undefined,
          model: { ...c.model, coverUrl: '' },
        })
      } catch {
        cleanCards.push(c)
      }
    } else {
      cleanCards.push(c)
    }
    if (i % 10 === 0) {
      onProgress?.('正在整理卡片与图片…', 15 + Math.round((i / totalCards) * 35))
    }
  }

  const mediaEntries: ZipEntryInput[] = []
  const mediaIndex: BackupMediaIndexItem[] = []
  const allMedia = Array.from(mediaMap.values())
  let mediaBytes = 0

  for (let i = 0; i < allMedia.length; i++) {
    const m = allMedia[i]
    const ext = mimeToExt(m.mime || m.blob.type)
    const path = `media/${m.id}.${ext}`
    const data = new Uint8Array(await m.blob.arrayBuffer())
    mediaBytes += data.byteLength
    mediaEntries.push({ name: path, blob: m.blob, crc: crc32(data) })
    mediaIndex.push({
      id: m.id,
      path,
      mime: m.mime || m.blob.type || 'image/jpeg',
      size: data.byteLength,
    })
    onProgress?.('正在打包图片资源…', 50 + Math.round(((i + 1) / Math.max(1, allMedia.length)) * 35))
  }

  const settings: BackupSettings = {
    shellTheme: getShellTheme(),
    savedCustomPreset: loadSavedCustomPreset(),
    activeReviewerId: getActiveReviewerId(),
    libraryViewMode: getLibraryViewMode(),
    onboardingDone: isOnboardingDone(),
  }

  const trashCount = cleanCards.filter((c) => c.deletedAt).length
  const stats: BackupStats = {
    cards: cleanCards.length - trashCount,
    trash: trashCount,
    reviewers: raw.reviewers.length,
    brands: raw.brands.length,
    headphones: raw.headphones.length,
    drafts: raw.drafts.length,
    mediaCount: mediaIndex.length,
    mediaBytes,
    hasTheme: Boolean(settings.shellTheme),
  }

  const manifest: BackupManifestV1 = {
    format: BACKUP_FORMAT,
    version: BACKUP_SCHEMA_VERSION,
    appVersion: BACKUP_APP_VERSION,
    exportedAt: Date.now(),
    stats,
    mediaIndex,
    cards: cleanCards,
    reviewers: raw.reviewers,
    brands: raw.brands,
    headphones: raw.headphones,
    drafts: raw.drafts,
    settings,
  }

  onProgress?.('正在生成备份压缩包…', 90)
  const manifestBytes = encoder.encode(JSON.stringify(manifest))
  const blob = createZipBlob([{ name: 'manifest.json', data: manifestBytes }, ...mediaEntries])
  const filename = `earcard-backup-${stamp()}.earcard.zip`
  onProgress?.('备份已就绪', 100)
  return { blob, filename, stats }
}

/** 导出备份：Web 直接下载，Android 分片写入缓存后返回 path 供 SAF 另存或分享。 */
export async function exportBackupToPlatform(
  blob: Blob,
  filename: string,
  onProgress?: (stage: string, pct: number) => void,
): Promise<{ nativePath?: string; downloaded?: boolean }> {
  if (!isBackupNative()) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return { downloaded: true }
  }

  onProgress?.('正在写入设备缓存…', 10)
  const { path } = await BackupPlugin.beginWrite({ name: filename })
  const chunkSize = 512 * 1024
  for (let offset = 0; offset < blob.size; offset += chunkSize) {
    const slice = new Uint8Array(await blob.slice(offset, offset + chunkSize).arrayBuffer())
    await BackupPlugin.appendChunk({ path, data: bytesToBase64(slice) })
    const pct = Math.min(100, Math.round(((offset + slice.byteLength) / Math.max(1, blob.size)) * 100))
    onProgress?.('正在写入设备缓存…', pct)
  }
  return { nativePath: path }
}

export async function saveNativeBackupToDevice(
  path: string,
  filename: string,
): Promise<{ saved: boolean; cancelled?: boolean; uri?: string }> {
  return BackupPlugin.saveToDevice({ path, name: filename })
}

export async function shareNativeBackup(path: string): Promise<void> {
  await BackupPlugin.shareBackup({ path })
}

/** 解析并校验用户选择的 .earcard.zip 文件，返回预览摘要与待导入数据。 */
function missingCovers(m: BackupManifestV1, records: MediaRecord[]) {
  const drafts = (Array.isArray(m.drafts) ? m.drafts : []).map(d => ({
    coverMediaId: 'coverMediaId' in d.value ? d.value.coverMediaId : undefined,
  }))
  return missingMediaIds([...m.cards, ...drafts], (m.mediaIndex ?? []).map(item => item.id),
    records.filter(r => r.blob.size > 0).map(r => r.id))
}

export async function inspectBackupFile(file: File): Promise<ParsedBackup> {
  if (!file || file.size === 0) {
    throw new Error('选择的备份文件为空')
  }
  const buffer = await file.arrayBuffer()
  const entries = await readZipEntries(buffer)
  const manifestBytes = entries.get('manifest.json')
  if (!manifestBytes) {
    throw new Error('备份包缺少 manifest.json，不是有效的 EarCard 备份')
  }

  let parsed: BackupManifestV1
  try {
    parsed = JSON.parse(decoder.decode(manifestBytes)) as BackupManifestV1
  } catch {
    throw new Error('备份清单 JSON 无法解析，文件可能已损坏')
  }

  if (!parsed || parsed.format !== BACKUP_FORMAT) {
    throw new Error('文件格式不匹配，请选择 EarCard 导出的 .earcard.zip 备份')
  }
  if (parsed.version !== BACKUP_SCHEMA_VERSION) {
    throw new Error(`备份版本不兼容（v${String(parsed.version)}），请更新应用后再试`)
  }
  if (!Array.isArray(parsed.cards) || !Array.isArray(parsed.reviewers) || !Array.isArray(parsed.brands)) {
    throw new Error('备份数据结构不完整')
  }

  const mediaRecords: MediaRecord[] = []
  const index = Array.isArray(parsed.mediaIndex) ? parsed.mediaIndex : []


  for (const item of index) {
    const bytes = entries.get(item.path)
    if (!bytes?.byteLength) continue
    if (item.size && bytes.length !== item.size) throw new Error('备份图片大小与清单不符')
    const mime = item.mime || extToMime(item.path.split('.').pop())
    mediaRecords.push({
      id: item.id,
      blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }),
      mime,
      createdAt: parsed.exportedAt || Date.now(),
    })
  }

  // 兜底：若 manifest 未列出但 media/ 下存在文件，也一并读取
  const indexedIds = new Set(mediaRecords.map((m) => m.id))
  for (const [entryName, bytes] of entries.entries()) {
    if (!bytes.byteLength || !entryName.startsWith('media/')) continue
    const base = entryName.slice('media/'.length)
    const dot = base.lastIndexOf('.')
    const id = dot > 0 ? base.slice(0, dot) : base
    if (!id || indexedIds.has(id)) continue
    const ext = dot > 0 ? base.slice(dot + 1) : 'jpg'
    const mime = extToMime(ext)
    mediaRecords.push({
      id,
      blob: new Blob([bytes as Uint8Array<ArrayBuffer>], { type: mime }),
      mime,
      createdAt: parsed.exportedAt || Date.now(),
    })
  }

  const missingMediaCount = missingCovers(parsed, mediaRecords).size
  const trashCount = parsed.cards.filter((c) => c.deletedAt).length
  const totalMediaBytes = mediaRecords.reduce((s, m) => s + m.blob.size, 0)
  const manifest: BackupManifestV1 = {
    ...parsed,
    stats: {
      cards: parsed.cards.length - trashCount,
      trash: trashCount,
      reviewers: parsed.reviewers.length,
      brands: parsed.brands.length,
      headphones: Array.isArray(parsed.headphones) ? parsed.headphones.length : 0,
      drafts: Array.isArray(parsed.drafts) ? parsed.drafts.length : 0,
      mediaCount: mediaRecords.length,
      mediaBytes: totalMediaBytes,
      hasTheme: Boolean(parsed.settings?.shellTheme),
    },
  }

  return {
    filename: file.name,
    fileSize: file.size,
    manifest,
    mediaRecords,
    missingMediaCount,
  }
}

/** 将已解析的备份按「合并」或「覆盖」写回本机数据库，并可选同步外观配色。 */
export async function restoreBackup(
  parsed: ParsedBackup,
  opts: {
    mode: 'merge' | 'overwrite'
    restoreSettings: boolean
    onProgress?: (stage: string, pct: number) => void
  },
): Promise<RestoreResult> {
  onProgressSafe(opts.onProgress, '正在写入图片与卡片数据…', 30)
  const m = parsed.manifest

  // 如果处于 localStorage 兜底环境（无 media 表），把 coverMediaId 退化为缩略图或 data URL
  const mediaById = new Map(parsed.mediaRecords.map((r) => [r.id, r]))
  const missing = missingCovers(m, parsed.mediaRecords)
  if (opts.mode === 'overwrite' && (missing.size || parsed.missingMediaCount)) {
    throw new Error('备份图片不完整，已阻止覆盖恢复')
  }
  const skippedKeys = new Set(m.cards.filter(c => c.coverMediaId && missing.has(c.coverMediaId)).map(c => 'card:' + c.id))
  let preparedCards = m.cards.filter(c => !skippedKeys.has('card:' + c.id))
  const drafts = (Array.isArray(m.drafts) ? m.drafts : []).filter(d =>
    !skippedKeys.has(d.key) && !('coverMediaId' in d.value && d.value.coverMediaId && missing.has(d.value.coverMediaId)))
  if (typeof indexedDB === 'undefined') {
    preparedCards = await Promise.all(
      preparedCards.map(async (c) => {
        if (!c.coverMediaId || c.model.coverUrl || c.coverThumb) return c
        const media = mediaById.get(c.coverMediaId)
        if (!media) return c
        const url = await blobToDataUrl(media.blob)
        return { ...c, coverThumb: url, model: { ...c.model, coverUrl: url } }
      }),
    )
  }

  const counts = await importAllStoreDataSafe(
    {
      cards: preparedCards,
      reviewers: m.reviewers,
      brands: m.brands,
      headphones: Array.isArray(m.headphones) ? m.headphones : [],
      drafts,
      media: parsed.mediaRecords,
    },
    opts.mode,
  )

  let appliedSettings = false
  if (opts.restoreSettings && m.settings) {
    onProgressSafe(opts.onProgress, '正在应用外观与偏好…', 85)
    if (m.settings.savedCustomPreset) {
      saveCustomPreset(m.settings.savedCustomPreset)
    }
    if (m.settings.shellTheme) {
      setShellTheme(m.settings.shellTheme)
      appliedSettings = true
    }
    if (opts.mode === 'overwrite') {
      setActiveReviewerId(m.settings.activeReviewerId ?? '')
    }
    if (m.settings.libraryViewMode) {
      setLibraryViewMode(m.settings.libraryViewMode)
    }
    if (m.settings.onboardingDone || m.cards.length > 0 || m.reviewers.length > 0) {
      markOnboardingDone()
    }
  } else if (m.cards.length > 0 || m.reviewers.length > 0) {
    markOnboardingDone()
  }

  onProgressSafe(opts.onProgress, '恢复完成', 100)
  return { mode: opts.mode, counts, appliedSettings }
}

function onProgressSafe(
  fn: ((stage: string, pct: number) => void) | undefined,
  stage: string,
  pct: number,
) {
  if (fn) fn(stage, pct)
}
