import { openDB } from 'idb'
import type { DBSchema, IDBPDatabase } from 'idb'
import type { CardModel, ParamPair } from '../render/types'
import { findBrandPreset, getPresetMatchKeys } from './brandPresets'
import {
  INLINE_SVG_LIMIT,
  OVERSIZED_AVATAR_LIMIT,
  bindPendingCoverToMediaId,
  compressOversizedAvatar,
  getMediaIdForUrl,
  getPendingCover,
  hashBlob,
  isOversizedRasterDataUrl,
  isSvgDataUrl,
  processCoverBlob,
  processCoverDataUrl,
  registerMediaObjectUrl,
  revokeAllMediaUrls,
} from './media'

/** 独立媒体资源记录：大图以二进制 Blob 落盘，彻底避免 Base64 撑爆 cards 表。 */
export interface MediaRecord {
  id: string
  blob: Blob
  mime: string
  createdAt: number
}

/** v2 草稿信封：剥离封面原图，仅保留 mediaId 引用。 */
export interface DraftEnvelopeV2 {
  __v: 2
  model: CardModel
  coverMediaId?: string
  updatedAt: number
}

export type StoredDraftValue = CardModel | DraftEnvelopeV2

/** 一张已保存卡片的记录。新卡将大图外置到 `media` 表，列表仅读取轻缩略图 `coverThumb`。 */
export interface CardRecord {
  id: string
  title: string
  brand: string
  /** 关联的耳机品牌库 id；空表示未归入具体品牌（归入未分类） */
  brandId?: string
  /** 归属的评测人档案 id；空表示未指定（旧卡） */
  reviewerId?: string
  /** 进回收站的时间；有值即视为已删除（只在回收站里出现） */
  deletedAt?: number
  /** 进回收站前所属评测人的名字，仅用于回收站里展示 */
  trashedReviewerName?: string
  /** 独立 media 表中的高清封面 Blob ID（新存储格式） */
  coverMediaId?: string
  /** 轻量 480px 缩略图 data URL（用于卡片库/回收站极速渲染） */
  coverThumb?: string
  updatedAt: number
  createdAt: number
  model: CardModel
}

/** 品牌库记录：支持中文名 + 英文名双语匹配与展示。 */
export interface BrandRecord {
  id: string
  /** 展示名称（由 zhName / enName 合成，如「声研 Acoustic」或单项） */
  name: string
  /** 中文名（可选，与 enName 至少填一项） */
  zhName?: string
  /** 英文名（可选，与 zhName 至少填一项） */
  enName?: string
  /** 归一化展示名（trim + 小写 + 连续空白折叠） */
  normalizedName: string
  createdAt: number
  updatedAt: number
}

/** 耳机档案：品牌 + 型号 + 上次这套听感标签，新建卡可一键带入。 */
export interface HeadphoneRecord {
  id: string
  brand: string
  model: string
  params: ParamPair[]
  updatedAt: number
}

/** 评测人档案：名字 + 头像（压缩后 data URL 落库）。 */
export interface ReviewerRecord {
  id: string
  name: string
  avatarUrl?: string
  updatedAt: number
}

export interface LibrarySnapshot {
  cards: CardRecord[]
  trashCount: number
  brands: BrandRecord[]
  reviewers: ReviewerRecord[]
  draftKeys: string[]
  legacyUnmigratedIds: string[]
  needsBrandSync: boolean
}

export interface StorageStats {
  cards: number
  trash: number
  reviewers: number
  brands: number
  headphones: number
  drafts: number
  mediaCount: number
  mediaBytes: number
  legacyUnmigrated: number
}

export interface StoreExportPayload {
  cards: CardRecord[]
  reviewers: ReviewerRecord[]
  brands: BrandRecord[]
  headphones: HeadphoneRecord[]
  drafts: { key: string; value: StoredDraftValue }[]
  media: MediaRecord[]
}

export interface ImportCounts {
  cardsAdded: number
  cardsUpdated: number
  cardsSkipped: number
  reviewersAdded: number
  reviewersUpdated: number
  brandsAdded: number
  brandsUpdated: number
  headphonesAdded: number
  headphonesUpdated: number
  draftsAdded: number
  mediaAdded: number
}

interface EarcardDB extends DBSchema {
  cards: {
    key: string
    value: CardRecord
    indexes: { 'by-updated': number }
  }
  drafts: {
    key: string
    value: StoredDraftValue
  }
  headphones: {
    key: string
    value: HeadphoneRecord
  }
  reviewers: {
    key: string
    value: ReviewerRecord
  }
  brands: {
    key: string
    value: BrandRecord
  }
  media: {
    key: string
    value: MediaRecord
  }
}

const DB_NAME = 'earcard'
const DB_VERSION = 5
const IDB_OPEN_TIMEOUT_MS = 8000

let dbPromise: Promise<IDBPDatabase<EarcardDB>> | null = null
let cachedSnapshot: LibrarySnapshot | null = null

export function getCachedLibrarySnapshot(): LibrarySnapshot | null {
  return cachedSnapshot
}

export function invalidateLibrarySnapshotCache(): void {
  cachedSnapshot = null
}

function db(): Promise<IDBPDatabase<EarcardDB>> {
  if (!dbPromise) {
    dbPromise = openDB<EarcardDB>(DB_NAME, DB_VERSION, {
      upgrade(database) {
        if (!database.objectStoreNames.contains('cards')) {
          const store = database.createObjectStore('cards', { keyPath: 'id' })
          store.createIndex('by-updated', 'updatedAt')
        }
        if (!database.objectStoreNames.contains('drafts')) {
          database.createObjectStore('drafts')
        }
        if (!database.objectStoreNames.contains('headphones')) {
          database.createObjectStore('headphones', { keyPath: 'id' })
        }
        if (!database.objectStoreNames.contains('reviewers')) {
          database.createObjectStore('reviewers', { keyPath: 'id' })
        }
        if (!database.objectStoreNames.contains('brands')) {
          database.createObjectStore('brands', { keyPath: 'id' })
        }
        if (!database.objectStoreNames.contains('media')) {
          database.createObjectStore('media', { keyPath: 'id' })
        }
      },
      blocked() {
        dbPromise = null
      },
      blocking() {
        if (dbPromise) {
          void dbPromise.then((d) => d.close()).catch(() => undefined)
        }
        dbPromise = null
      },
      terminated() {
        dbPromise = null
      },
    }).catch((err) => {
      dbPromise = null
      throw err
    })
  }
  return dbPromise
}

function isDraftEnvelopeV2(v: unknown): v is DraftEnvelopeV2 {
  return Boolean(v && typeof v === 'object' && (v as DraftEnvelopeV2).__v === 2 && (v as DraftEnvelopeV2).model)
}

function isLegacyOversizedCard(c: CardRecord): boolean {
  if (!c.coverMediaId && isOversizedRasterDataUrl(c.model.coverUrl)) return true
  if (isOversizedRasterDataUrl(c.model.reviewer?.avatarUrl, OVERSIZED_AVATAR_LIMIT)) return true
  return false
}

export function newId(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** 列表/缩略图专用：优先返回轻缩略图，回退至内嵌 coverUrl。 */
export function getCardPreviewCover(rec: Pick<CardRecord, 'coverThumb' | 'model'>): string {
  return rec.coverThumb || rec.model.coverUrl || ''
}

/* ------------------------------------------------------------------ *
 * 兜底存储：仅在环境确实禁用 IndexedDB 时切到 localStorage；
 * 超时只重置连接并抛错，绝不永久锁死 lsMode，防止真机慢启动误丢数据。
 * ------------------------------------------------------------------ */
const LS_KEY = 'earcard.cards.v1'
let lsMode = false

function isPermanentIdbError(err: unknown): boolean {
  const name = err && typeof err === 'object' && 'name' in err ? String((err as { name: unknown }).name) : ''
  return name === 'SecurityError' || name === 'InvalidStateError'
}

function lsRead(): CardRecord[] {
  try {
    const raw = localStorage.getItem(LS_KEY)
    return raw ? (JSON.parse(raw) as CardRecord[]) : []
  } catch {
    return []
  }
}

function lsWrite(rows: CardRecord[], requireSuccess = true) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(rows))
  } catch (error) {
    if (requireSuccess) throw error
  }
}

async function canUseIdb(): Promise<boolean> {
  if (lsMode) return false
  if (typeof indexedDB === 'undefined') {
    lsMode = true
    return false
  }
  let timer: number | undefined
  try {
    await Promise.race([
      db(),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('idb-timeout')), IDB_OPEN_TIMEOUT_MS)
      }),
    ])
    return true
  } catch (err) {
    if (isPermanentIdbError(err)) {
      lsMode = true
      return false
    }
    dbPromise = null
    throw new Error('IndexedDB 打开超时，请稍后重试')
  } finally {
    if (timer !== undefined) window.clearTimeout(timer)
  }
}

/* ---------- 独立 media Blob 仓 ---------- */

export async function putMediaBlob(blob: Blob, forcedId?: string): Promise<string> {
  const d = await db()
  const id = forcedId || (await hashBlob(blob))
  const existing = await d.getKey('media', id)
  if (!existing) {
    await d.put('media', {
      id,
      blob,
      mime: blob.type || 'image/jpeg',
      createdAt: Date.now(),
    })
  }
  return id
}

export async function getMediaBlob(id: string): Promise<Blob | undefined> {
  if (!(await canUseIdb())) return undefined
  const rec = await (await db()).get('media', id)
  return rec?.blob
}

export async function getMediaObjectUrl(id: string): Promise<string | undefined> {
  const blob = await getMediaBlob(id)
  if (!blob) return undefined
  return registerMediaObjectUrl(id, blob)
}

/** 按需水合单张卡的高清封面 URL（供编辑器与 1080px 导出使用）。 */
export async function hydrateCardModel(rec: CardRecord): Promise<CardModel> {
  if (!rec.coverMediaId) return rec.model
  const current = rec.model.coverUrl
  if (current && !current.startsWith('media:') && !isSvgDataUrl(current)) {
    return rec.model
  }
  try {
    const url = await getMediaObjectUrl(rec.coverMediaId)
    return {
      ...rec.model,
      coverUrl: url || rec.coverThumb || current || '',
    }
  } catch {
    return {
      ...rec.model,
      coverUrl: rec.coverThumb || current || '',
    }
  }
}

/** 删除已不再被任何卡片或草稿引用的 media Blob。 */
export async function gcOrphanMediaSafe(candidateIds: string[]): Promise<void> {
  const unique = Array.from(new Set(candidateIds.filter(Boolean)))
  if (!unique.length) return
  if (!(await canUseIdb())) return
  const d = await db()
  const tx = d.transaction(['cards', 'drafts', 'media'], 'readwrite')
  const [cards, drafts] = await Promise.all([
    tx.objectStore('cards').getAll(),
    tx.objectStore('drafts').getAll(),
  ])
  const used = new Set<string>()
  for (const c of cards) {
    if (c.coverMediaId) used.add(c.coverMediaId)
  }
  for (const dr of drafts) {
    if (isDraftEnvelopeV2(dr) && dr.coverMediaId) used.add(dr.coverMediaId)
  }
  for (const id of unique) {
    if (!used.has(id)) {
      await tx.objectStore('media').delete(id)
    }
  }
  await tx.done
}

/**
 * 把封面整理成适合落库的结构：
 * - 空封面 / 小 SVG：保持内联
 * - 已有 mediaId 且与当前卡一致：直接复用，零重编码
 * - pendingCover（编辑器刚压缩好的）：写入 media 表并绑定 URL
 * - 其余 blob: / raster data URL：压缩后写入 media 表并生成 coverThumb
 */
async function prepareCoverForStorage(
  model: CardModel,
  existing?: CardRecord,
  useIdb = true,
): Promise<{ model: CardModel; coverMediaId?: string; coverThumb?: string }> {
  const rawAvatar = model.reviewer?.avatarUrl
  const compactAvatar = await compressOversizedAvatar(rawAvatar)
  const baseModel: CardModel =
    compactAvatar !== rawAvatar && model.reviewer
      ? { ...model, reviewer: { ...model.reviewer, avatarUrl: compactAvatar } }
      : model

  const rawUrl = (baseModel.coverUrl || '').trim()
  if (!rawUrl) {
    return {
      model: { ...baseModel, coverUrl: '' },
      coverMediaId: undefined,
      coverThumb: undefined,
    }
  }

  // 小 SVG（演示卡 / 矢量封面）保留内联，无需拆表
  if (isSvgDataUrl(rawUrl) && rawUrl.length < INLINE_SVG_LIMIT) {
    return {
      model: { ...baseModel, coverUrl: rawUrl },
      coverMediaId: undefined,
      coverThumb: rawUrl,
    }
  }

  if (!useIdb) {
    const frozen = await freezeUrl(rawUrl)
    const pending = getPendingCover(rawUrl)
    return {
      model: { ...baseModel, coverUrl: pending?.thumbDataUrl || frozen },
      coverMediaId: undefined,
      coverThumb: pending?.thumbDataUrl || frozen,
    }
  }

  // 1) 已绑定 mediaId 的 blob URL（打开旧卡编辑后保存）
  const boundId = getMediaIdForUrl(rawUrl)
  if (boundId) {
    if (existing?.coverMediaId === boundId && existing.coverThumb) {
      return {
        model: { ...baseModel, coverUrl: '' },
        coverMediaId: boundId,
        coverThumb: existing.coverThumb,
      }
    }
    const existingBlob = await getMediaBlob(boundId)
    if (existingBlob) {
      let thumb = existing?.coverMediaId === boundId ? existing.coverThumb : undefined
      if (!thumb) {
        const res = await processCoverBlob(existingBlob)
        thumb = res.thumbDataUrl
      }
      return {
        model: { ...baseModel, coverUrl: '' },
        coverMediaId: boundId,
        coverThumb: thumb,
      }
    }
  }

  // 2) 编辑器刚刚通过 processCoverFile 压缩好的 pending 封面
  const pending = getPendingCover(rawUrl)
  if (pending) {
    const mediaId = await putMediaBlob(pending.blob)
    bindPendingCoverToMediaId(rawUrl, mediaId)
    return {
      model: { ...baseModel, coverUrl: '' },
      coverMediaId: mediaId,
      coverThumb: pending.thumbDataUrl,
    }
  }

  // 3) 兼容其他 blob: 或 raster data: URL（如老数据回填、seed 等）
  if (rawUrl.startsWith('blob:')) {
    try {
      const blob = await fetch(rawUrl).then((r) => r.blob())
      const { fullBlob, thumbDataUrl } = await processCoverBlob(blob)
      const mediaId = await putMediaBlob(fullBlob)
      return {
        model: { ...baseModel, coverUrl: '' },
        coverMediaId: mediaId,
        coverThumb: thumbDataUrl,
      }
    } catch {
      return {
        model: { ...baseModel, coverUrl: '' },
        coverMediaId: undefined,
        coverThumb: undefined,
      }
    }
  }

  if (rawUrl.startsWith('data:image/')) {
    try {
      const { fullBlob, thumbDataUrl } = await processCoverDataUrl(rawUrl)
      const mediaId = await putMediaBlob(fullBlob)
      return {
        model: { ...baseModel, coverUrl: '' },
        coverMediaId: mediaId,
        coverThumb: thumbDataUrl,
      }
    } catch {
      return {
        model: { ...baseModel, coverUrl: rawUrl },
        coverMediaId: undefined,
        coverThumb: undefined,
      }
    }
  }

  // 外链 URL 保持原样
  return {
    model: baseModel,
    coverMediaId: undefined,
    coverThumb: rawUrl,
  }
}

/* ---------- 卡片读写 ---------- */

export async function listCards(): Promise<CardRecord[]> {
  const d = await db()
  const all = await d.getAllFromIndex('cards', 'by-updated')
  return all.filter((r) => !r.deletedAt).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function getCard(id: string): Promise<CardRecord | undefined> {
  const d = await db()
  return d.get('cards', id)
}

export async function saveCard(
  model: CardModel,
  id?: string,
  reviewerId?: string,
  draftKey?: string,
): Promise<CardRecord> {
  const d = await db()
  const now = Date.now()
  const existing = id ? await d.get('cards', id) : undefined
  const hpBrand = (model.hpBrand ?? '').trim()
  const matchedBrand = hpBrand ? await ensureBrandSafe(hpBrand) : undefined
  const prepared = await prepareCoverForStorage(model, existing, true)
  const record: CardRecord = {
    id: existing?.id ?? id ?? newId(),
    title: prepared.model.title.trim() || prepared.model.brand.trim() || '未命名卡片',
    brand: prepared.model.brand,
    brandId: matchedBrand?.id,
    reviewerId: reviewerId ?? existing?.reviewerId,
    coverMediaId: prepared.coverMediaId,
    coverThumb: prepared.coverThumb,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    model: prepared.model,
  }
  if (draftKey) {
    const tx = d.transaction(['cards', 'drafts'], 'readwrite')
    await Promise.all([
      tx.objectStore('cards').put(record),
      tx.objectStore('drafts').delete(draftKey),
      tx.done,
    ])
  } else {
    await d.put('cards', record)
  }
  if (existing?.coverMediaId && existing.coverMediaId !== record.coverMediaId) {
    void gcOrphanMediaSafe([existing.coverMediaId]).catch(() => undefined)
  }
  invalidateLibrarySnapshotCache()
  return record
}

export async function deleteCard(id: string): Promise<void> {
  const d = await db()
  const tx = d.transaction(['cards', 'drafts'], 'readwrite')
  const card = await tx.objectStore('cards').get(id)
  const draft = await tx.objectStore('drafts').get('card:' + id)
  await tx.objectStore('cards').delete(id)
  await tx.objectStore('drafts').delete('card:' + id)
  await tx.done
  const ids = [card?.coverMediaId, isDraftEnvelopeV2(draft) ? draft.coverMediaId : undefined]
  void gcOrphanMediaSafe(ids.filter((v): v is string => !!v)).catch(() => undefined)
  invalidateLibrarySnapshotCache()
}

/** 清空回收站：把所有已软删除的卡永久移除并清理孤儿媒体。 */
export async function emptyTrash(): Promise<void> {
  const d = await db()
  const tx = d.transaction(['cards', 'drafts'], 'readwrite')
  const all = await tx.objectStore('cards').getAll()
  const candidateMedia: string[] = []
  for (const r of all) {
    if (r.deletedAt) {
      if (r.coverMediaId) candidateMedia.push(r.coverMediaId)
      const key = 'card:' + r.id
      const draft = await tx.objectStore('drafts').get(key)
      if (isDraftEnvelopeV2(draft) && draft.coverMediaId) candidateMedia.push(draft.coverMediaId)
      await tx.objectStore('drafts').delete(key)
      await tx.objectStore('cards').delete(r.id)
    }
  }
  await tx.done
  if (candidateMedia.length) {
    void gcOrphanMediaSafe(candidateMedia).catch(() => undefined)
  }
  invalidateLibrarySnapshotCache()
}

/** 回收站列表（按删除时间倒序）。 */
export async function listTrash(): Promise<CardRecord[]> {
  const d = await db()
  const all = await d.getAllFromIndex('cards', 'by-updated')
  return all.filter((r) => r.deletedAt).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
}

/** 软删除：进回收站，保留原归属信息。 */
export async function trashCard(id: string, reviewerName?: string): Promise<void> {
  const d = await db()
  const rec = await d.get('cards', id)
  if (!rec) return
  await d.put('cards', { ...rec, deletedAt: Date.now(), updatedAt: Date.now(), trashedReviewerName: reviewerName ?? rec.trashedReviewerName })
  invalidateLibrarySnapshotCache()
}

/** 删掉某个评测人时，把他名下的卡整体放进回收站。 */
export async function trashCardsByReviewer(reviewerId: string, reviewerName?: string): Promise<number> {
  const d = await db()
  const all = await d.getAllFromIndex('cards', 'by-updated')
  const mine = all.filter((r) => r.reviewerId === reviewerId && !r.deletedAt)
  if (!mine.length) return 0
  const tx = d.transaction('cards', 'readwrite')
  const now = Date.now()
  for (const rec of mine) {
    await tx.store.put({ ...rec, deletedAt: now, updatedAt: now, trashedReviewerName: reviewerName ?? rec.trashedReviewerName })
  }
  await tx.done
  invalidateLibrarySnapshotCache()
  return mine.length
}

/** 从回收站恢复：必须指定新的评测人。 */
export async function restoreCard(id: string, reviewerId: string): Promise<void> {
  const d = await db()
  const rec = await d.get('cards', id)
  if (!rec) return
  await d.put('cards', {
    ...rec,
    reviewerId,
    deletedAt: undefined,
    trashedReviewerName: undefined,
    updatedAt: Date.now(),
  })
  invalidateLibrarySnapshotCache()
}

/** 把已有卡改归属到另一个评测人。 */
export async function setCardReviewer(id: string, reviewerId: string): Promise<void> {
  const d = await db()
  const rec = await d.get('cards', id)
  if (!rec) return
  await d.put('cards', { ...rec, reviewerId, updatedAt: Date.now() })
  invalidateLibrarySnapshotCache()
}

/** 复制一张卡为新记录（新 id、共享去重 media Blob 零额外占用）。 */
export async function duplicateCard(id: string): Promise<CardRecord | undefined> {
  const d = await db()
  const rec = await d.get('cards', id)
  if (!rec) return undefined
  const now = Date.now()
  const copy: CardRecord = {
    ...rec,
    id: newId(),
    title: `${rec.title} 副本`,
    createdAt: now,
    updatedAt: now,
    model: { ...rec.model },
  }
  await d.put('cards', copy)
  invalidateLibrarySnapshotCache()
  return copy
}

async function freezeUrl(url: string): Promise<string> {
  if (!url || !url.startsWith('blob:')) return url
  try {
    const blob = await fetch(url).then((r) => r.blob())
    return await new Promise<string>((resolve, reject) => {
      const fr = new FileReader()
      fr.onload = () => resolve(String(fr.result))
      fr.onerror = () => reject(new Error('图片转换失败'))
      fr.readAsDataURL(blob)
    })
  } catch {
    return ''
  }
}

/* ---------- 单事务卡片库快照读取 ---------- */

export async function loadLibrarySnapshotSafe(): Promise<LibrarySnapshot> {
  if (await canUseIdb()) {
    const d = await db()
    const tx = d.transaction(['cards', 'brands', 'reviewers', 'drafts'], 'readonly')
    const [allCards, brands, reviewers, rawDraftKeys] = await Promise.all([
      tx.objectStore('cards').index('by-updated').getAll(),
      tx.objectStore('brands').getAll(),
      tx.objectStore('reviewers').getAll(),
      tx.objectStore('drafts').getAllKeys(),
      tx.done,
    ])
    const brandIds = new Set(brands.map((b) => b.id))
    const cards: CardRecord[] = []
    const legacyUnmigratedIds: string[] = []
    let trashCount = 0
    let needsBrandSync = false

    for (let i = allCards.length - 1; i >= 0; i--) {
      const c = allCards[i]
      if (isLegacyOversizedCard(c)) legacyUnmigratedIds.push(c.id)
      if (c.deletedAt) {
        trashCount += 1
        continue
      }
      cards.push(c)
      const hpBrand = (c.model.hpBrand ?? '').trim()
      if ((!hpBrand && c.brandId) || (hpBrand && (!c.brandId || !brandIds.has(c.brandId)))) {
        needsBrandSync = true
      }
    }
    cards.sort((a, b) => b.updatedAt - a.updatedAt)
    brands.sort((a, b) => b.updatedAt - a.updatedAt)
    reviewers.sort((a, b) => b.updatedAt - a.updatedAt)

    const snap: LibrarySnapshot = {
      cards,
      trashCount,
      brands,
      reviewers,
      draftKeys: rawDraftKeys.map(String),
      legacyUnmigratedIds,
      needsBrandSync,
    }
    cachedSnapshot = snap
    return snap
  }

  // localStorage 兜底路径
  const all = lsRead()
  const brands = lsReadProfiles<BrandRecord>(BRANDS_KEY).sort((a, b) => b.updatedAt - a.updatedAt)
  const reviewers = lsReadProfiles<ReviewerRecord>(RV_KEY).sort((a, b) => b.updatedAt - a.updatedAt)
  const brandIds = new Set(brands.map((b) => b.id))
  const cards = all.filter((r) => !r.deletedAt).sort((a, b) => b.updatedAt - a.updatedAt)
  const trashCount = all.length - cards.length
  const needsBrandSync = cards.some((c) => {
    const hpBrand = (c.model.hpBrand ?? '').trim()
    return (!hpBrand && Boolean(c.brandId)) || (Boolean(hpBrand) && (!c.brandId || !brandIds.has(c.brandId)))
  })
  const snap: LibrarySnapshot = {
    cards,
    trashCount,
    brands,
    reviewers,
    draftKeys: await listDraftKeysSafe(),
    legacyUnmigratedIds: [],
    needsBrandSync,
  }
  cachedSnapshot = snap
  return snap
}

/* ---------- 旧数据平滑后台迁移 ---------- */

let migrationRunning = false

export async function migrateLegacyCardsSafe(
  onProgress?: (done: number, total: number) => void,
): Promise<number> {
  if (migrationRunning) return 0
  if (!(await canUseIdb())) return 0
  migrationRunning = true
  try {
    const d = await db()
    const allCards = await d.getAll('cards')
    const targets = allCards.filter(isLegacyOversizedCard)
    const reviewers = await d.getAll('reviewers')
    const rvTargets = reviewers.filter((r) =>
      isOversizedRasterDataUrl(r.avatarUrl, OVERSIZED_AVATAR_LIMIT),
    )

    const total = targets.length + rvTargets.length
    if (total === 0) return 0

    let done = 0
    onProgress?.(0, total)

    for (const card of targets) {
      try {
        const prepared = await prepareCoverForStorage(card.model, card, true)
        const updated: CardRecord = {
          ...card,
          coverMediaId: prepared.coverMediaId,
          coverThumb: prepared.coverThumb,
          model: prepared.model,
        }
        await d.put('cards', updated)
      } catch {
        /* 单张失败不阻塞其余卡片迁移 */
      }
      done += 1
      onProgress?.(done, total)
      await new Promise((r) => window.setTimeout(r, 40))
    }

    for (const rv of rvTargets) {
      try {
        const nextAv = await compressOversizedAvatar(rv.avatarUrl)
        if (nextAv && nextAv !== rv.avatarUrl) {
          await d.put('reviewers', { ...rv, avatarUrl: nextAv })
        }
      } catch {
        /* 静默跳过 */
      }
      done += 1
      onProgress?.(done, total)
      await new Promise((r) => window.setTimeout(r, 20))
    }

    return done
  } finally {
    migrationRunning = false
  }
}

/* ---------- Safe API 封装 ---------- */

export async function listCardsSafe(): Promise<CardRecord[]> {
  if (await canUseIdb()) return listCards()
  return lsRead().filter((r) => !r.deletedAt).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function getCardSafe(id: string): Promise<CardRecord | undefined> {
  if (await canUseIdb()) return getCard(id)
  return lsRead().find((r) => r.id === id)
}

const draftStorageKey = (key: string) => `earcard.draft.v1.${key}`

export async function listDraftKeysSafe(): Promise<string[]> {
  if (await canUseIdb()) {
    const keys = await (await db()).getAllKeys('drafts')
    return keys.map(String)
  }
  const prefix = 'earcard.draft.v1.'
  const out: string[] = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k && k.startsWith(prefix)) out.push(k.slice(prefix.length))
  }
  return out
}

export async function getDraft(key: string): Promise<CardModel | undefined> {
  if (await canUseIdb()) {
    const raw = await (await db()).get('drafts', key)
    if (!raw) return undefined
    if (isDraftEnvelopeV2(raw)) {
      let coverUrl = raw.model.coverUrl || ''
      if (raw.coverMediaId) {
        const url = await getMediaObjectUrl(raw.coverMediaId)
        if (url) coverUrl = url
      }
      return { ...raw.model, coverUrl }
    }
    return raw
  }
  const value = localStorage.getItem(draftStorageKey(key))
  if (!value) return undefined
  const raw = JSON.parse(value) as StoredDraftValue
  return isDraftEnvelopeV2(raw) ? raw.model : raw
}

export async function writeDraft(key: string, model: CardModel): Promise<void> {
  if (await canUseIdb()) {
    const d = await db()
    const rawCover = (model.coverUrl || '').trim()
    let coverMediaId: string | undefined
    let storedCoverUrl = rawCover

    if (rawCover && !(isSvgDataUrl(rawCover) && rawCover.length < INLINE_SVG_LIMIT)) {
      const boundId = getMediaIdForUrl(rawCover)
      if (boundId) {
        coverMediaId = boundId
        storedCoverUrl = ''
      } else {
        const pending = getPendingCover(rawCover)
        if (pending) {
          coverMediaId = await putMediaBlob(pending.blob)
          bindPendingCoverToMediaId(rawCover, coverMediaId)
          storedCoverUrl = ''
        } else if (isOversizedRasterDataUrl(rawCover)) {
          const { fullBlob } = await processCoverDataUrl(rawCover)
          coverMediaId = await putMediaBlob(fullBlob)
          storedCoverUrl = ''
        }
      }
    }

    const compactAvatar = await compressOversizedAvatar(model.reviewer?.avatarUrl)
    const cleanModel: CardModel = {
      ...model,
      coverUrl: storedCoverUrl,
      reviewer: model.reviewer ? { ...model.reviewer, avatarUrl: compactAvatar } : undefined,
    }
    const envelope: DraftEnvelopeV2 = {
      __v: 2,
      model: cleanModel,
      coverMediaId,
      updatedAt: Date.now(),
    }
    await d.put('drafts', envelope, key)
    invalidateLibrarySnapshotCache()
    return
  }
  localStorage.setItem(draftStorageKey(key), JSON.stringify(model))
  invalidateLibrarySnapshotCache()
}

export async function deleteDraft(key: string): Promise<void> {
  if (await canUseIdb()) {
    const d = await db()
    const existing = await d.get('drafts', key)
    await d.delete('drafts', key)
    if (isDraftEnvelopeV2(existing) && existing.coverMediaId) {
      void gcOrphanMediaSafe([existing.coverMediaId]).catch(() => undefined)
    }
    invalidateLibrarySnapshotCache()
    return
  }
  localStorage.removeItem(draftStorageKey(key))
  invalidateLibrarySnapshotCache()
}

export async function saveCardSafe(
  model: CardModel,
  id?: string,
  reviewerId?: string,
  draftKey?: string,
): Promise<CardRecord> {
  if (await canUseIdb()) return saveCard(model, id, reviewerId, draftKey)
  const now = Date.now()
  const rows = lsRead()
  const existing = id ? rows.find((r) => r.id === id) : undefined
  const hpBrand = (model.hpBrand ?? '').trim()
  const matchedBrand = hpBrand ? await ensureBrandSafe(hpBrand) : undefined
  const prepared = await prepareCoverForStorage(model, existing, false)
  const record: CardRecord = {
    id: existing?.id ?? id ?? newId(),
    title: prepared.model.title.trim() || prepared.model.brand.trim() || '未命名卡片',
    brand: prepared.model.brand,
    brandId: matchedBrand?.id,
    reviewerId: reviewerId ?? existing?.reviewerId,
    coverThumb: prepared.coverThumb,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    model: prepared.model,
  }
  lsWrite([record, ...rows.filter((r) => r.id !== record.id)], Boolean(draftKey))
  if (draftKey) localStorage.removeItem(draftStorageKey(draftKey))
  invalidateLibrarySnapshotCache()
  return record
}

export async function deleteCardSafe(id: string): Promise<void> {
  if (await canUseIdb()) return deleteCard(id)
  lsWrite(lsRead().filter((r) => r.id !== id), true)
  localStorage.removeItem(draftStorageKey('card:' + id))
  invalidateLibrarySnapshotCache()
}

export async function listTrashSafe(): Promise<CardRecord[]> {
  if (await canUseIdb()) return listTrash()
  return lsRead().filter((r) => r.deletedAt).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
}

export async function emptyTrashSafe(): Promise<void> {
  if (await canUseIdb()) return emptyTrash()
  const rows = lsRead()
  lsWrite(rows.filter((r) => !r.deletedAt), true)
  for (const r of rows) if (r.deletedAt) localStorage.removeItem(draftStorageKey('card:' + r.id))
  invalidateLibrarySnapshotCache()
}

export async function trashCardSafe(id: string, reviewerName?: string): Promise<void> {
  if (await canUseIdb()) return trashCard(id, reviewerName)
  const rows = lsRead()
  const rec = rows.find((r) => r.id === id)
  if (!rec) return
  lsWrite(rows.map((r) => (r.id === id ? { ...r, deletedAt: Date.now(), updatedAt: Date.now(), trashedReviewerName: reviewerName ?? r.trashedReviewerName } : r)))
  invalidateLibrarySnapshotCache()
}

export async function trashCardsByReviewerSafe(reviewerId: string, reviewerName?: string): Promise<number> {
  if (await canUseIdb()) return trashCardsByReviewer(reviewerId, reviewerName)
  const rows = lsRead()
  const now = Date.now()
  let n = 0
  lsWrite(rows.map((r) => {
    if (r.reviewerId !== reviewerId || r.deletedAt) return r
    n += 1
    return { ...r, deletedAt: now, updatedAt: now, trashedReviewerName: reviewerName ?? r.trashedReviewerName }
  }))
  invalidateLibrarySnapshotCache()
  return n
}

export async function restoreCardSafe(id: string, reviewerId: string): Promise<void> {
  if (await canUseIdb()) return restoreCard(id, reviewerId)
  const rows = lsRead()
  lsWrite(rows.map((r) => (r.id === id
    ? { ...r, reviewerId, deletedAt: undefined, trashedReviewerName: undefined, updatedAt: Date.now() }
    : r)))
  invalidateLibrarySnapshotCache()
}

export async function setCardReviewerSafe(id: string, reviewerId: string): Promise<void> {
  if (await canUseIdb()) return setCardReviewer(id, reviewerId)
  const rows = lsRead()
  lsWrite(rows.map((r) => (r.id === id ? { ...r, reviewerId, updatedAt: Date.now() } : r)))
  invalidateLibrarySnapshotCache()
}

export async function duplicateCardSafe(id: string): Promise<CardRecord | undefined> {
  if (await canUseIdb()) return duplicateCard(id)
  const rows = lsRead()
  const rec = rows.find((r) => r.id === id)
  if (!rec) return undefined
  const now = Date.now()
  const copy: CardRecord = { ...rec, id: newId(), title: `${rec.title} 副本`, createdAt: now, updatedAt: now }
  lsWrite([copy, ...rows])
  invalidateLibrarySnapshotCache()
  return copy
}

/* ---------- 耳机档案 ---------- */

export async function listHeadphones(): Promise<HeadphoneRecord[]> {
  const d = await db()
  const all = await d.getAll('headphones')
  return all.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function saveHeadphone(input: {
  id?: string
  brand: string
  model: string
  params: ParamPair[]
}): Promise<HeadphoneRecord> {
  const d = await db()
  const rec: HeadphoneRecord = {
    id: input.id ?? newId(),
    brand: input.brand.trim(),
    model: input.model.trim(),
    params: input.params,
    updatedAt: Date.now(),
  }
  await d.put('headphones', rec)
  return rec
}

export async function deleteHeadphone(id: string): Promise<void> {
  const d = await db()
  await d.delete('headphones', id)
}

/* ---------- 评测人档案 ---------- */

export async function listReviewers(): Promise<ReviewerRecord[]> {
  const d = await db()
  const all = await d.getAll('reviewers')
  return all.sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function saveReviewer(input: {
  id?: string
  name: string
  avatarUrl?: string
}): Promise<ReviewerRecord> {
  const d = await db()
  const avatarUrl = await compressOversizedAvatar(input.avatarUrl)
  const rec: ReviewerRecord = {
    id: input.id ?? newId(),
    name: input.name.trim(),
    avatarUrl,
    updatedAt: Date.now(),
  }
  await d.put('reviewers', rec)
  invalidateLibrarySnapshotCache()
  return rec
}

export async function deleteReviewer(id: string): Promise<void> {
  const d = await db()
  await d.delete('reviewers', id)
  invalidateLibrarySnapshotCache()
}

/* ---------- localStorage 兜底 ---------- */

const HP_KEY = 'earcard.headphones.v1'
const RV_KEY = 'earcard.reviewers.v1'

function lsReadProfiles<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T[]) : []
  } catch {
    return []
  }
}

function lsWriteProfiles<T>(key: string, rows: T[]) {
  try {
    localStorage.setItem(key, JSON.stringify(rows))
  } catch {
    /* 配额满时静默失败 */
  }
}

export async function listHeadphonesSafe(): Promise<HeadphoneRecord[]> {
  if (await canUseIdb()) return listHeadphones()
  return lsReadProfiles<HeadphoneRecord>(HP_KEY).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function saveHeadphoneSafe(input: {
  id?: string
  brand: string
  model: string
  params: ParamPair[]
}): Promise<HeadphoneRecord> {
  if (await canUseIdb()) return saveHeadphone(input)
  const rec: HeadphoneRecord = {
    id: input.id ?? newId(),
    brand: input.brand.trim(),
    model: input.model.trim(),
    params: input.params,
    updatedAt: Date.now(),
  }
  const rows = lsReadProfiles<HeadphoneRecord>(HP_KEY).filter((r) => r.id !== rec.id)
  lsWriteProfiles(HP_KEY, [rec, ...rows])
  return rec
}

export async function deleteHeadphoneSafe(id: string): Promise<void> {
  if (await canUseIdb()) return deleteHeadphone(id)
  lsWriteProfiles(HP_KEY, lsReadProfiles<HeadphoneRecord>(HP_KEY).filter((r) => r.id !== id))
}

export async function listReviewersSafe(): Promise<ReviewerRecord[]> {
  if (await canUseIdb()) return listReviewers()
  return lsReadProfiles<ReviewerRecord>(RV_KEY).sort((a, b) => b.updatedAt - a.updatedAt)
}

export async function saveReviewerSafe(input: {
  id?: string
  name: string
  avatarUrl?: string
}): Promise<ReviewerRecord> {
  if (await canUseIdb()) return saveReviewer(input)
  const avatarUrl = await compressOversizedAvatar(input.avatarUrl)
  const rec: ReviewerRecord = {
    id: input.id ?? newId(),
    name: input.name.trim(),
    avatarUrl,
    updatedAt: Date.now(),
  }
  const rows = lsReadProfiles<ReviewerRecord>(RV_KEY).filter((r) => r.id !== rec.id)
  lsWriteProfiles(RV_KEY, [rec, ...rows])
  invalidateLibrarySnapshotCache()
  return rec
}

export async function deleteReviewerSafe(id: string): Promise<void> {
  if (await canUseIdb()) return deleteReviewer(id)
  lsWriteProfiles(RV_KEY, lsReadProfiles<ReviewerRecord>(RV_KEY).filter((r) => r.id !== id))
  invalidateLibrarySnapshotCache()
}

/** 当前选中的评测人 id（'' = 全部评测人）；只存在本机。 */
const ACTIVE_KEY = 'earcard.activeReviewer.v1'

export function getActiveReviewerId(): string {
  try {
    return localStorage.getItem(ACTIVE_KEY) ?? ''
  } catch {
    return ''
  }
}

export function setActiveReviewerId(id: string): void {
  try {
    if (id) localStorage.setItem(ACTIVE_KEY, id)
    else localStorage.removeItem(ACTIVE_KEY)
  } catch {
    /* 存储不可用时静默 */
  }
}

/* ---------- 品牌库（双语自动匹配与轻管理） ---------- */

const BRANDS_KEY = 'earcard.brands.v1'
const LIB_VIEW_KEY = 'earcard.libViewMode.v1'
const CJK_RE = /[\u3400-\u9fff]/
const LATIN_RE = /[A-Za-z]/

export type LibraryViewMode = 'time' | 'brand-flat' | 'brand-dir'

export function getLibraryViewMode(): LibraryViewMode {
  try {
    const v = localStorage.getItem(LIB_VIEW_KEY)
    if (v === 'time' || v === 'brand-flat' || v === 'brand-dir') return v
  } catch {
    /* 存储不可用时回退默认 */
  }
  return 'time'
}

export function setLibraryViewMode(mode: LibraryViewMode): void {
  try {
    localStorage.setItem(LIB_VIEW_KEY, mode)
  } catch {
    /* 存储不可用时静默 */
  }
}

export function normalizeBrandName(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, ' ')
}

export function formatBrandDisplayName(zhName?: string, enName?: string): string {
  const zh = (zhName ?? '').trim()
  const en = (enName ?? '').trim()
  return [zh, en].filter(Boolean).join(' ')
}

export function parseBrandInput(raw: string): { zhName?: string; enName?: string; name: string } {
  const clean = raw.trim().replace(/\s+/g, ' ')
  if (!clean) return { name: '' }
  const tokens = clean.split(/\s*[/／]\s*|\s+/).filter(Boolean)
  if (tokens.length >= 2) {
    const zhParts: string[] = []
    const enParts: string[] = []
    let ambiguous = false
    for (const tok of tokens) {
      const hasCjk = CJK_RE.test(tok)
      const hasLat = LATIN_RE.test(tok)
      if (hasCjk && !hasLat) zhParts.push(tok)
      else if (hasLat && !hasCjk) enParts.push(tok)
      else {
        ambiguous = true
        break
      }
    }
    if (!ambiguous && zhParts.length > 0 && enParts.length > 0) {
      const zhName = zhParts.join(' ')
      const enName = enParts.join(' ')
      return { zhName, enName, name: formatBrandDisplayName(zhName, enName) }
    }
  }
  if (CJK_RE.test(clean)) return { zhName: clean, name: clean }
  return { enName: clean, name: clean }
}

export function getBrandMatchKeys(brand: Pick<BrandRecord, 'name' | 'zhName' | 'enName'>): Set<string> {
  const keys = new Set<string>()
  const add = (v?: string) => {
    const norm = normalizeBrandName(v ?? '')
    if (norm) keys.add(norm)
  }
  add(brand.name)
  add(brand.zhName)
  add(brand.enName)
  const zh = (brand.zhName ?? '').trim()
  const en = (brand.enName ?? '').trim()
  if (zh && en) {
    add(`${zh} ${en}`)
    add(`${en} ${zh}`)
    add(`${zh}/${en}`)
    add(`${en}/${zh}`)
  }
  return keys
}

export function findMatchingBrand(brands: BrandRecord[], rawInput?: string): BrandRecord | undefined {
  const norm = normalizeBrandName(rawInput ?? '')
  if (!norm) return undefined
  const direct = brands.find((b) => getBrandMatchKeys(b).has(norm))
  if (direct) return direct
  const parsed = parseBrandInput(rawInput ?? '')
  const pZh = normalizeBrandName(parsed.zhName ?? '')
  const pEn = normalizeBrandName(parsed.enName ?? '')
  if (pZh || pEn) {
    const byPart = brands.find((b) => {
      const bZh = normalizeBrandName(b.zhName ?? '')
      const bEn = normalizeBrandName(b.enName ?? '')
      if (pZh && bZh && pZh === bZh) return true
      if (pEn && bEn && pEn === bEn) return true
      return false
    })
    if (byPart) return byPart
  }
  const preset = findBrandPreset(rawInput)
  if (!preset) return undefined
  const presetKeys = getPresetMatchKeys(preset)
  return brands.find((b) => {
    for (const k of getBrandMatchKeys(b)) {
      if (presetKeys.has(k)) return true
    }
    return false
  })
}

function composeCardTitle(brand?: string, model?: string): string {
  const b = (brand ?? '').trim()
  const m = (model ?? '').trim()
  if (b && m) return `${b} ${m}`
  return b || m
}

async function readAllBrandsRaw(): Promise<BrandRecord[]> {
  if (await canUseIdb()) {
    const all = await (await db()).getAll('brands')
    return all.sort((a, b) => b.updatedAt - a.updatedAt)
  }
  return lsReadProfiles<BrandRecord>(BRANDS_KEY).sort((a, b) => b.updatedAt - a.updatedAt)
}

async function putBrandRaw(rec: BrandRecord): Promise<void> {
  invalidateLibrarySnapshotCache()
  if (await canUseIdb()) {
    await (await db()).put('brands', rec)
    return
  }
  const rows = lsReadProfiles<BrandRecord>(BRANDS_KEY).filter((r) => r.id !== rec.id)
  lsWriteProfiles(BRANDS_KEY, [rec, ...rows])
}

async function deleteBrandRaw(brandId: string): Promise<void> {
  invalidateLibrarySnapshotCache()
  if (await canUseIdb()) {
    await (await db()).delete('brands', brandId)
    return
  }
  lsWriteProfiles(BRANDS_KEY, lsReadProfiles<BrandRecord>(BRANDS_KEY).filter((r) => r.id !== brandId))
}

async function readAllCardsRaw(): Promise<CardRecord[]> {
  if (await canUseIdb()) return (await db()).getAll('cards')
  return lsRead()
}

async function putCardsBatchRaw(updated: CardRecord[]): Promise<void> {
  if (!updated.length) return
  if (await canUseIdb()) {
    const d = await db()
    const tx = d.transaction('cards', 'readwrite')
    for (const rec of updated) await tx.store.put(rec)
    await tx.done
    return
  }
  const map = new Map(updated.map((r) => [r.id, r]))
  lsWrite(lsRead().map((r) => map.get(r.id) ?? r))
}

export async function listBrandsSafe(): Promise<BrandRecord[]> {
  return readAllBrandsRaw()
}

export async function ensureBrandSafe(rawName: string): Promise<BrandRecord | undefined> {
  const clean = rawName.trim().replace(/\s+/g, ' ')
  if (!clean) return undefined
  const all = await readAllBrandsRaw()
  const matched = findMatchingBrand(all, clean)
  const now = Date.now()
  if (matched) {
    const bumped: BrandRecord = { ...matched, updatedAt: now }
    await putBrandRaw(bumped)
    return bumped
  }
  const preset = findBrandPreset(clean)
  const resolved = preset
    ? {
        zhName: preset.zhName,
        enName: preset.enName,
        name: formatBrandDisplayName(preset.zhName, preset.enName),
      }
    : parseBrandInput(clean)
  const created: BrandRecord = {
    id: newId(),
    name: resolved.name,
    zhName: resolved.zhName,
    enName: resolved.enName,
    normalizedName: normalizeBrandName(resolved.name),
    createdAt: now,
    updatedAt: now,
  }
  await putBrandRaw(created)
  return created
}

/** 启动或刷新时，为尚未绑定 brandId 的旧卡按 hpBrand 静默补齐关联（不改动卡片 updatedAt）。 */
export async function syncBrandsFromCardsSafe(): Promise<{ brands: BrandRecord[]; updatedCards: boolean }> {
  let brands = await readAllBrandsRaw()
  const brandIds = new Set(brands.map((b) => b.id))
  const cards = await readAllCardsRaw()
  const toUpdate: CardRecord[] = []

  for (const card of cards) {
    if (card.deletedAt) continue
    const hpBrand = (card.model.hpBrand ?? '').trim()
    if (!hpBrand) {
      if (card.brandId) toUpdate.push({ ...card, brandId: undefined })
      continue
    }
    if (card.brandId && brandIds.has(card.brandId)) continue
    let matched = findMatchingBrand(brands, hpBrand)
    if (!matched) {
      matched = await ensureBrandSafe(hpBrand)
      if (matched) {
        brands = [matched, ...brands]
        brandIds.add(matched.id)
      }
    }
    if (matched && card.brandId !== matched.id) {
      toUpdate.push({ ...card, brandId: matched.id })
    }
  }

  if (toUpdate.length) {
    await putCardsBatchRaw(toUpdate)
    invalidateLibrarySnapshotCache()
  }
  return { brands: await readAllBrandsRaw(), updatedCards: toUpdate.length > 0 }
}

export async function renameBrandSafe(
  brandId: string,
  input: { zhName?: string; enName?: string },
): Promise<{ ok: true; brand: BrandRecord } | { ok: false; reason: 'empty' | 'not-found' | 'conflict'; conflict?: BrandRecord }> {
  const all = await readAllBrandsRaw()
  const current = all.find((b) => b.id === brandId)
  if (!current) return { ok: false, reason: 'not-found' }

  const zh = (input.zhName ?? '').trim() || undefined
  const en = (input.enName ?? '').trim() || undefined
  const nextName = formatBrandDisplayName(zh, en)
  if (!nextName) return { ok: false, reason: 'empty' }

  const nextKeys = getBrandMatchKeys({ name: nextName, zhName: zh, enName: en })
  const conflict = all.find((other) => {
    if (other.id === brandId) return false
    const otherKeys = getBrandMatchKeys(other)
    for (const k of nextKeys) {
      if (otherKeys.has(k)) return true
    }
    return false
  })
  if (conflict) return { ok: false, reason: 'conflict', conflict }

  const updated: BrandRecord = {
    ...current,
    name: nextName,
    zhName: zh,
    enName: en,
    normalizedName: normalizeBrandName(nextName),
    updatedAt: Date.now(),
  }
  await putBrandRaw(updated)

  const cards = await readAllCardsRaw()
  const changedCards: CardRecord[] = []
  for (const card of cards) {
    if (card.brandId === brandId) {
      const hpNorm = normalizeBrandName(card.model.hpBrand ?? '')
      if (!nextKeys.has(hpNorm)) {
        const nextTitle = card.model.titleManual
          ? card.model.title
          : composeCardTitle(nextName, card.model.hpModel)
        changedCards.push({
          ...card,
          title: nextTitle.trim() || card.title,
          model: {
            ...card.model,
            hpBrand: nextName,
            title: nextTitle,
          },
        })
      }
    } else if (!card.brandId) {
      const hpNorm = normalizeBrandName(card.model.hpBrand ?? '')
      if (hpNorm && nextKeys.has(hpNorm)) {
        changedCards.push({ ...card, brandId })
      }
    }
  }
  if (changedCards.length) await putCardsBatchRaw(changedCards)

  return { ok: true, brand: updated }
}

export async function mergeBrandSafe(sourceId: string, targetId: string): Promise<void> {
  if (sourceId === targetId) return
  const all = await readAllBrandsRaw()
  const target = all.find((b) => b.id === targetId)
  if (!target) return
  const targetKeys = getBrandMatchKeys(target)
  const cards = await readAllCardsRaw()
  const changedCards: CardRecord[] = []

  for (const card of cards) {
    if (card.brandId !== sourceId) continue
    const hpNorm = normalizeBrandName(card.model.hpBrand ?? '')
    if (targetKeys.has(hpNorm)) {
      changedCards.push({ ...card, brandId: target.id })
    } else {
      const nextTitle = card.model.titleManual
        ? card.model.title
        : composeCardTitle(target.name, card.model.hpModel)
      changedCards.push({
        ...card,
        brandId: target.id,
        title: nextTitle.trim() || card.title,
        model: {
          ...card.model,
          hpBrand: target.name,
          title: nextTitle,
        },
      })
    }
  }

  if (changedCards.length) await putCardsBatchRaw(changedCards)
  await putBrandRaw({ ...target, updatedAt: Date.now() })
  await deleteBrandRaw(sourceId)
}

export async function deleteBrandSafe(brandId: string): Promise<void> {
  const cards = await readAllCardsRaw()
  const changedCards: CardRecord[] = []
  for (const card of cards) {
    if (card.brandId !== brandId) continue
    changedCards.push({
      ...card,
      brandId: undefined,
      model: {
        ...card.model,
        hpBrand: '',
      },
    })
  }
  if (changedCards.length) await putCardsBatchRaw(changedCards)
  await deleteBrandRaw(brandId)
}

/* ---------- 存储诊断 & 全量备份/恢复底层接口 ---------- */

export async function getStorageStatsSafe(): Promise<StorageStats> {
  if (await canUseIdb()) {
    const d = await db()
    const tx = d.transaction(['cards', 'reviewers', 'brands', 'headphones', 'drafts', 'media'], 'readonly')
    const [cards, reviewers, brands, headphones, draftKeys, media] = await Promise.all([
      tx.objectStore('cards').getAll(),
      tx.objectStore('reviewers').getAll(),
      tx.objectStore('brands').getAll(),
      tx.objectStore('headphones').getAll(),
      tx.objectStore('drafts').getAllKeys(),
      tx.objectStore('media').getAll(),
      tx.done,
    ])
    let trash = 0
    let legacyUnmigrated = 0
    for (const c of cards) {
      if (c.deletedAt) trash += 1
      if (isLegacyOversizedCard(c)) legacyUnmigrated += 1
    }
    for (const r of reviewers) {
      if (isOversizedRasterDataUrl(r.avatarUrl, OVERSIZED_AVATAR_LIMIT)) legacyUnmigrated += 1
    }
    const mediaBytes = media.reduce((sum, m) => sum + (m.blob?.size ?? 0), 0)
    return {
      cards: cards.length - trash,
      trash,
      reviewers: reviewers.length,
      brands: brands.length,
      headphones: headphones.length,
      drafts: draftKeys.length,
      mediaCount: media.length,
      mediaBytes,
      legacyUnmigrated,
    }
  }

  const cards = lsRead()
  const trash = cards.filter((c) => c.deletedAt).length
  return {
    cards: cards.length - trash,
    trash,
    reviewers: lsReadProfiles<ReviewerRecord>(RV_KEY).length,
    brands: lsReadProfiles<BrandRecord>(BRANDS_KEY).length,
    headphones: lsReadProfiles<HeadphoneRecord>(HP_KEY).length,
    drafts: (await listDraftKeysSafe()).length,
    mediaCount: 0,
    mediaBytes: 0,
    legacyUnmigrated: 0,
  }
}

export async function exportAllStoreDataSafe(): Promise<StoreExportPayload> {
  if (await canUseIdb()) {
    const d = await db()
    const tx = d.transaction(['cards', 'reviewers', 'brands', 'headphones', 'drafts', 'media'], 'readonly')
    const [cards, reviewers, brands, headphones, draftKeys, draftVals, media] = await Promise.all([
      tx.objectStore('cards').getAll(),
      tx.objectStore('reviewers').getAll(),
      tx.objectStore('brands').getAll(),
      tx.objectStore('headphones').getAll(),
      tx.objectStore('drafts').getAllKeys(),
      tx.objectStore('drafts').getAll(),
      tx.objectStore('media').getAll(),
      tx.done,
    ])
    const drafts = draftKeys.map((k, idx) => ({
      key: String(k),
      value: draftVals[idx],
    }))
    return { cards, reviewers, brands, headphones, drafts, media }
  }

  const draftKeys = await listDraftKeysSafe()
  const drafts: { key: string; value: StoredDraftValue }[] = []
  for (const key of draftKeys) {
    const raw = localStorage.getItem(draftStorageKey(key))
    if (!raw) continue
    try {
      drafts.push({ key, value: JSON.parse(raw) as StoredDraftValue })
    } catch {
      /* 忽略损坏草稿 */
    }
  }
  return {
    cards: lsRead(),
    reviewers: lsReadProfiles<ReviewerRecord>(RV_KEY),
    brands: lsReadProfiles<BrandRecord>(BRANDS_KEY),
    headphones: lsReadProfiles<HeadphoneRecord>(HP_KEY),
    drafts,
    media: [],
  }
}

function revision(c: CardRecord) {
  return Math.max(c.updatedAt || 0, c.deletedAt || 0)
}

// Never revive an older draft over a saved card. Legacy drafts lack reliable timestamps.
function eligibleDraft(key: string, value: StoredDraftValue, cards: Map<string, CardRecord>) {
  if (!key.startsWith('card:')) return key.startsWith('new:')
  const card = cards.get(key.slice(5))
  return card && !card.deletedAt && isDraftEnvelopeV2(value) && value.updatedAt > revision(card)
}

export async function importAllStoreDataSafe(
  payload: StoreExportPayload,
  mode: 'merge' | 'overwrite',
): Promise<ImportCounts> {
  const counts: ImportCounts = {
    cardsAdded: 0,
    cardsUpdated: 0,
    cardsSkipped: 0,
    reviewersAdded: 0,
    reviewersUpdated: 0,
    brandsAdded: 0,
    brandsUpdated: 0,
    headphonesAdded: 0,
    headphonesUpdated: 0,
    draftsAdded: 0,
    mediaAdded: 0,
  }

  for (const list of [payload.cards, payload.reviewers, payload.brands, payload.headphones, payload.media]) {
    const ids = new Set<string>()
    for (const row of list) {
      if (typeof row?.id !== 'string' || !row.id.trim() || ids.has(row.id)) throw new Error('备份记录 ID 缺失或重复')
      ids.add(row.id)
    }
  }
  const validModel = (m: CardModel) => m && (m.theme === 'light' || m.theme === 'dark')
    && typeof m.title === 'string' && typeof m.body === 'string' && typeof m.brand === 'string'
    && typeof m.coverUrl === 'string' && Array.isArray(m.params) && !!m.radar
  if (payload.cards.some(c => !validModel(c.model))) throw new Error('备份卡片数据不完整')
  if (payload.drafts.some(d => !d || typeof d.key !== 'string' ||
    !validModel(isDraftEnvelopeV2(d.value) ? d.value.model : d.value))) throw new Error('备份草稿数据不完整')
  revokeAllMediaUrls()
  invalidateLibrarySnapshotCache()

  if (await canUseIdb()) {
    const d = await db()
    const tx = d.transaction(['cards', 'reviewers', 'brands', 'headphones', 'drafts', 'media'], 'readwrite')

    if (mode === 'overwrite') {
      await Promise.all([
        tx.objectStore('cards').clear(),
        tx.objectStore('reviewers').clear(),
        tx.objectStore('brands').clear(),
        tx.objectStore('headphones').clear(),
        tx.objectStore('drafts').clear(),
        tx.objectStore('media').clear(),
      ])
      for (const m of payload.media) {
        await tx.objectStore('media').put(m)
        counts.mediaAdded += 1
      }
      for (const r of payload.reviewers) {
        await tx.objectStore('reviewers').put(r)
        counts.reviewersAdded += 1
      }
      for (const b of payload.brands) {
        await tx.objectStore('brands').put(b)
        counts.brandsAdded += 1
      }
      for (const h of payload.headphones) {
        await tx.objectStore('headphones').put(h)
        counts.headphonesAdded += 1
      }
      for (const c of payload.cards) {
        await tx.objectStore('cards').put(c)
        counts.cardsAdded += 1
      }
      for (const dr of payload.drafts) {
        await tx.objectStore('drafts').put(dr.value, dr.key)
        counts.draftsAdded += 1
      }
      await tx.done
      return counts
    }

    // 合并模式：按 id 去重，保留 updatedAt 较新的版本
    const [existingCards, existingReviewers, existingBrands, existingHeadphones, existingDraftKeys, existingMediaKeys] =
      await Promise.all([
        tx.objectStore('cards').getAll(),
        tx.objectStore('reviewers').getAll(),
        tx.objectStore('brands').getAll(),
        tx.objectStore('headphones').getAll(),
        tx.objectStore('drafts').getAllKeys(),
        tx.objectStore('media').getAllKeys(),
      ])

    const mediaKeySet = new Set(existingMediaKeys.map(String))
    for (const m of payload.media) {
      if (!mediaKeySet.has(m.id)) {
        await tx.objectStore('media').put(m)
        counts.mediaAdded += 1
      }
    }

    const rvMap = new Map(existingReviewers.map((r) => [r.id, r]))
    for (const r of payload.reviewers) {
      const cur = rvMap.get(r.id)
      if (!cur) {
        await tx.objectStore('reviewers').put(r)
        counts.reviewersAdded += 1
      } else if ((r.updatedAt ?? 0) > (cur.updatedAt ?? 0)) {
        await tx.objectStore('reviewers').put(r)
        counts.reviewersUpdated += 1
      }
    }

    const brandMap = new Map(existingBrands.map((b) => [b.id, b]))
    for (const b of payload.brands) {
      const cur = brandMap.get(b.id)
      if (!cur) {
        await tx.objectStore('brands').put(b)
        counts.brandsAdded += 1
      } else if ((b.updatedAt ?? 0) > (cur.updatedAt ?? 0)) {
        await tx.objectStore('brands').put(b)
        counts.brandsUpdated += 1
      }
    }

    const hpMap = new Map(existingHeadphones.map((h) => [h.id, h]))
    for (const h of payload.headphones) {
      const cur = hpMap.get(h.id)
      if (!cur) {
        await tx.objectStore('headphones').put(h)
        counts.headphonesAdded += 1
      } else if ((h.updatedAt ?? 0) > (cur.updatedAt ?? 0)) {
        await tx.objectStore('headphones').put(h)
        counts.headphonesUpdated += 1
      }
    }

    const draftKeySet = new Set(existingDraftKeys.map(String))
    const cardMap = new Map(existingCards.map((c) => [c.id, c]))
    for (const c of payload.cards) {
      const cur = cardMap.get(c.id)
      if (!cur) {
        cardMap.set(c.id, c)
        await tx.objectStore('cards').put(c)
        counts.cardsAdded += 1
      } else if (revision(c) > revision(cur) && !draftKeySet.has('card:' + c.id)) {
        cardMap.set(c.id, c)
        await tx.objectStore('cards').put(c)
        counts.cardsUpdated += 1
      } else {
        counts.cardsSkipped += 1
      }
    }

    for (const dr of payload.drafts) {
      if (!draftKeySet.has(dr.key) && eligibleDraft(dr.key, dr.value, cardMap)) {
        await tx.objectStore('drafts').put(dr.value, dr.key)
        counts.draftsAdded += 1
      }
    }

    await tx.done
    return counts
  }

  // localStorage 兜底模式导入
  if (mode === 'overwrite') {
    lsWrite(payload.cards)
    lsWriteProfiles(RV_KEY, payload.reviewers)
    lsWriteProfiles(BRANDS_KEY, payload.brands)
    lsWriteProfiles(HP_KEY, payload.headphones)
    const oldDrafts = await listDraftKeysSafe()
    for (const k of oldDrafts) localStorage.removeItem(draftStorageKey(k))
    for (const dr of payload.drafts) {
      localStorage.setItem(draftStorageKey(dr.key), JSON.stringify(dr.value))
    }
    counts.cardsAdded = payload.cards.length
    counts.reviewersAdded = payload.reviewers.length
    counts.brandsAdded = payload.brands.length
    counts.headphonesAdded = payload.headphones.length
    counts.draftsAdded = payload.drafts.length
    return counts
  }

  const cardMap = new Map(lsRead().map((c) => [c.id, c]))
  for (const c of payload.cards) {
    const cur = cardMap.get(c.id)
    if (!cur) {
      cardMap.set(c.id, c)
      counts.cardsAdded += 1
    } else if (revision(c) > revision(cur) && !localStorage.getItem(draftStorageKey('card:' + c.id))) {
      cardMap.set(c.id, c)
      counts.cardsUpdated += 1
    } else {
      counts.cardsSkipped += 1
    }
  }
  lsWrite(Array.from(cardMap.values()))

  const mergeList = <T extends { id: string; updatedAt: number }>(
    key: string,
    incoming: T[],
  ): { added: number; updated: number } => {
    const map = new Map(lsReadProfiles<T>(key).map((r) => [r.id, r]))
    let added = 0
    let updated = 0
    for (const item of incoming) {
      const cur = map.get(item.id)
      if (!cur) {
        map.set(item.id, item)
        added += 1
      } else if ((item.updatedAt ?? 0) > (cur.updatedAt ?? 0)) {
        map.set(item.id, item)
        updated += 1
      }
    }
    lsWriteProfiles(key, Array.from(map.values()))
    return { added, updated }
  }
  const rvRes = mergeList(RV_KEY, payload.reviewers)
  counts.reviewersAdded = rvRes.added
  counts.reviewersUpdated = rvRes.updated
  const bRes = mergeList(BRANDS_KEY, payload.brands)
  counts.brandsAdded = bRes.added
  counts.brandsUpdated = bRes.updated
  const hRes = mergeList(HP_KEY, payload.headphones)
  counts.headphonesAdded = hRes.added
  counts.headphonesUpdated = hRes.updated
  for (const dr of payload.drafts) {
    if (!localStorage.getItem(draftStorageKey(dr.key)) && eligibleDraft(dr.key, dr.value, cardMap)) {
      localStorage.setItem(draftStorageKey(dr.key), JSON.stringify(dr.value))
      counts.draftsAdded += 1
    }
  }
  return counts
}
