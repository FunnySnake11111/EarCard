import { openDB } from 'idb'
import type { DBSchema, IDBPDatabase } from 'idb'
import type { CardModel, ParamPair } from '../render/types'
import { findBrandPreset, getPresetMatchKeys } from './brandPresets'

/** 一张已保存卡片的记录。`model` 里只放可序列化字段（图片以 data URL 落库）。 */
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

/** 评测人档案：名字 + 头像（头像以 data URL 落库）。 */
export interface ReviewerRecord {
  id: string
  name: string
  avatarUrl?: string
  updatedAt: number
}

interface EarcardDB extends DBSchema {
  cards: {
    key: string
    value: CardRecord
    indexes: { 'by-updated': number }
  }
  drafts: {
    key: string
    value: CardModel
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
}

let dbPromise: Promise<IDBPDatabase<EarcardDB>> | null = null

function db() {
  if (!dbPromise) {
    dbPromise = openDB<EarcardDB>('earcard', 4, {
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
      },
    })
  }
  return dbPromise
}

export function newId(): string {
  const bytes = new Uint8Array(8)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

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
  const record: CardRecord = {
    id: existing?.id ?? id ?? newId(),
    title: model.title.trim() || model.brand.trim() || '未命名卡片',
    brand: model.brand,
    brandId: matchedBrand?.id,
    reviewerId: reviewerId ?? existing?.reviewerId,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    model: await materializeImages(model),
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
  return record
}

export async function deleteCard(id: string): Promise<void> {
  const d = await db()
  await d.delete('cards', id)
}

/** 清空回收站：把所有已软删除的卡永久移除。 */
export async function emptyTrash(): Promise<void> {
  const d = await db()
  const all = await d.getAll('cards')
  const tx = d.transaction('cards', 'readwrite')
  for (const r of all) {
    if (r.deletedAt) await tx.store.delete(r.id)
  }
  await tx.done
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
  await d.put('cards', { ...rec, deletedAt: Date.now(), trashedReviewerName: reviewerName ?? rec.trashedReviewerName })
}

/** 删掉某个评测人时，把他名下的卡整体放进回收站。 */
export async function trashCardsByReviewer(reviewerId: string, reviewerName?: string): Promise<number> {
  const d = await db()
  const all = await d.getAllFromIndex('cards', 'by-updated')
  const mine = all.filter((r) => r.reviewerId === reviewerId && !r.deletedAt)
  for (const rec of mine) {
    await d.put('cards', { ...rec, deletedAt: Date.now(), trashedReviewerName: reviewerName ?? rec.trashedReviewerName })
  }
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
}

/** 把已有卡改归属到另一个评测人。 */
export async function setCardReviewer(id: string, reviewerId: string): Promise<void> {
  const d = await db()
  const rec = await d.get('cards', id)
  if (!rec) return
  await d.put('cards', { ...rec, reviewerId, updatedAt: Date.now() })
}

/** 复制一张卡为新记录（新 id、图片各自独立）。 */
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
  return copy
}

/**
 * 把会话内的 blob: URL 转成 data URL 再入库。
 * 否则页面刷新后 blob URL 失效，卡片封面会变空。
 */
async function materializeImages(model: CardModel): Promise<CardModel> {
  const coverUrl = await freezeUrl(model.coverUrl)
  const avatarUrl = model.reviewer?.avatarUrl ? await freezeUrl(model.reviewer.avatarUrl) : undefined
  return {
    ...model,
    coverUrl,
    reviewer: model.reviewer ? { ...model.reviewer, avatarUrl } : undefined,
  }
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


/* ------------------------------------------------------------------ *
 * 兜底存储：某些环境（无头浏览器、WebView 隐私模式）拿不到 IndexedDB，
 * open 会一直挂起。这里用 localStorage 提供同一套 API，保证功能可用。
 * ------------------------------------------------------------------ */
const LS_KEY = 'earcard.cards.v1'
let lsMode = false

function lsRead(): CardRecord[] {
  try {
    const raw = localStorage.getItem(LS_KEY)
    return raw ? (JSON.parse(raw) as CardRecord[]) : []
  } catch {
    return []
  }
}

function lsWrite(rows: CardRecord[], requireSuccess = false) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(rows))
  } catch (error) {
    if (requireSuccess) throw error
  }
}

async function canUseIdb(): Promise<boolean> {
  if (lsMode) return false
  try {
    await Promise.race([
      db(),
      new Promise((_, reject) => window.setTimeout(() => reject(new Error('idb-timeout')), 1500)),
    ])
    return true
  } catch {
    lsMode = true
    return false
  }
}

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
  if (await canUseIdb()) return (await db()).get('drafts', key)
  const value = localStorage.getItem(draftStorageKey(key))
  return value ? (JSON.parse(value) as CardModel) : undefined
}

export async function writeDraft(key: string, model: CardModel): Promise<void> {
  if (await canUseIdb()) {
    await (await db()).put('drafts', model, key)
    return
  }
  localStorage.setItem(draftStorageKey(key), JSON.stringify(model))
}

export async function deleteDraft(key: string): Promise<void> {
  if (await canUseIdb()) {
    await (await db()).delete('drafts', key)
    return
  }
  localStorage.removeItem(draftStorageKey(key))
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
  const record: CardRecord = {
    id: existing?.id ?? id ?? newId(),
    title: model.title.trim() || model.brand.trim() || '未命名卡片',
    brand: model.brand,
    brandId: matchedBrand?.id,
    reviewerId: reviewerId ?? existing?.reviewerId,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    model: await materializeImages(model),
  }
  lsWrite([record, ...rows.filter((r) => r.id !== record.id)], Boolean(draftKey))
  if (draftKey) localStorage.removeItem(draftStorageKey(draftKey))
  return record
}

export async function deleteCardSafe(id: string): Promise<void> {
  if (await canUseIdb()) return deleteCard(id)
  lsWrite(lsRead().filter((r) => r.id !== id))
}

export async function listTrashSafe(): Promise<CardRecord[]> {
  if (await canUseIdb()) return listTrash()
  return lsRead().filter((r) => r.deletedAt).sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
}

export async function emptyTrashSafe(): Promise<void> {
  if (await canUseIdb()) return emptyTrash()
  lsWrite(lsRead().filter((r) => !r.deletedAt))
}

export async function trashCardSafe(id: string, reviewerName?: string): Promise<void> {
  if (await canUseIdb()) return trashCard(id, reviewerName)
  const rows = lsRead()
  const rec = rows.find((r) => r.id === id)
  if (!rec) return
  lsWrite(rows.map((r) => (r.id === id ? { ...r, deletedAt: Date.now(), trashedReviewerName: reviewerName ?? r.trashedReviewerName } : r)))
}

export async function trashCardsByReviewerSafe(reviewerId: string, reviewerName?: string): Promise<number> {
  if (await canUseIdb()) return trashCardsByReviewer(reviewerId, reviewerName)
  const rows = lsRead()
  const now = Date.now()
  let n = 0
  lsWrite(rows.map((r) => {
    if (r.reviewerId !== reviewerId || r.deletedAt) return r
    n += 1
    return { ...r, deletedAt: now, trashedReviewerName: reviewerName ?? r.trashedReviewerName }
  }))
  return n
}

export async function restoreCardSafe(id: string, reviewerId: string): Promise<void> {
  if (await canUseIdb()) return restoreCard(id, reviewerId)
  const rows = lsRead()
  lsWrite(rows.map((r) => (r.id === id
    ? { ...r, reviewerId, deletedAt: undefined, trashedReviewerName: undefined, updatedAt: Date.now() }
    : r)))
}

export async function setCardReviewerSafe(id: string, reviewerId: string): Promise<void> {
  if (await canUseIdb()) return setCardReviewer(id, reviewerId)
  const rows = lsRead()
  lsWrite(rows.map((r) => (r.id === id ? { ...r, reviewerId, updatedAt: Date.now() } : r)))
}

export async function duplicateCardSafe(id: string): Promise<CardRecord | undefined> {
  if (await canUseIdb()) return duplicateCard(id)
  const rows = lsRead()
  const rec = rows.find((r) => r.id === id)
  if (!rec) return undefined
  const now = Date.now()
  const copy: CardRecord = { ...rec, id: newId(), title: `${rec.title} 副本`, createdAt: now, updatedAt: now }
  lsWrite([copy, ...rows])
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
  const rec: ReviewerRecord = {
    id: input.id ?? newId(),
    name: input.name.trim(),
    avatarUrl: input.avatarUrl,
    updatedAt: Date.now(),
  }
  await d.put('reviewers', rec)
  return rec
}

export async function deleteReviewer(id: string): Promise<void> {
  const d = await db()
  await d.delete('reviewers', id)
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
  const rec: ReviewerRecord = {
    id: input.id ?? newId(),
    name: input.name.trim(),
    avatarUrl: input.avatarUrl,
    updatedAt: Date.now(),
  }
  const rows = lsReadProfiles<ReviewerRecord>(RV_KEY).filter((r) => r.id !== rec.id)
  lsWriteProfiles(RV_KEY, [rec, ...rows])
  return rec
}

export async function deleteReviewerSafe(id: string): Promise<void> {
  if (await canUseIdb()) return deleteReviewer(id)
  lsWriteProfiles(RV_KEY, lsReadProfiles<ReviewerRecord>(RV_KEY).filter((r) => r.id !== id))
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
  if (await canUseIdb()) {
    await (await db()).put('brands', rec)
    return
  }
  const rows = lsReadProfiles<BrandRecord>(BRANDS_KEY).filter((r) => r.id !== rec.id)
  lsWriteProfiles(BRANDS_KEY, [rec, ...rows])
}

async function deleteBrandRaw(brandId: string): Promise<void> {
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
export async function syncBrandsFromCardsSafe(): Promise<BrandRecord[]> {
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

  if (toUpdate.length) await putCardsBatchRaw(toUpdate)
  return readAllBrandsRaw()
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
