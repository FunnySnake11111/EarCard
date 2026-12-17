import { useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import {
  duplicateCardSafe as duplicateCard,
  emptyTrashSafe,
  getActiveReviewerId,
  getLibraryViewMode,
  listCardsSafe as listCards,
  listDraftKeysSafe,
  listReviewersSafe,
  listTrashSafe,
  restoreCardSafe,
  saveCardSafe as saveCard,
  saveReviewerSafe,
  setActiveReviewerId,
  setCardReviewerSafe,
  setLibraryViewMode,
  syncBrandsFromCardsSafe,
  trashCardSafe,
} from './store'
import ReviewerPick from './ReviewerPick'
import { findBrandPreset } from './brandPresets'
import TrashPanel from './TrashPanel'
import BrandManageSheet, { type BrandManageTarget } from './BrandManageSheet'
import type { BrandRecord, CardRecord, LibraryViewMode, ReviewerRecord } from './store'
import { PALETTES } from '../render/tokens'
import { formatPrice } from '../render/types'
import { SAMPLE_CASES } from '../dev/sample'
import { createDemoCardModel } from './demoCard'
import { shouldAutoStartOnboarding } from './onboarding'
import Profiles from './Profiles'
import { EqLoaderBars, EqScoreBars, PaletteIcon } from './BrandMarks'
import { ThemePaletteBody } from './ThemePaletteSheet'
import ConfirmSheet from './ConfirmSheet'
import { isNative, prepareExport, saveToGallery, shareExport, type ExportedCard } from './exportCard'
import { nativeToast } from './nativeToast'
import { SHELL_TONES, useShellTheme } from './shellTone'
import './editor.skin.css'
import './library.skin.css'

function MoreDotsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="3.2" cy="8" r="1.35" fill="currentColor" />
      <circle cx="8" cy="8" r="1.35" fill="currentColor" />
      <circle cx="12.8" cy="8" r="1.35" fill="currentColor" />
    </svg>
  )
}

function ChevronDownIcon({ size = 13 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 12 12" fill="none" aria-hidden="true">
      <path d="M2.5 4.5L6 8L9.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function SearchIcon({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="4.8" stroke="currentColor" strokeWidth="1.6" />
      <path d="M10.6 10.6L13.8 13.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}

const LONG_PRESS_MS = 450
const MOVE_CANCEL_PX = 8
let rememberedBrandKey: string | null = null

function fmtShortDate(ts: number) {
  const d = new Date(ts)
  const p = (n: number) => String(n).padStart(2, '0')
  const nowYear = new Date().getFullYear()
  return d.getFullYear() === nowYear
    ? `${p(d.getMonth() + 1)}.${p(d.getDate())}`
    : `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())}`
}

const LEGACY_CASE_TITLES = ['案例 01', '案例 02', '案例 03', '案例 04', '案例 05', '案例 06']

async function createCaseCards() {
  const reviewerId = getActiveReviewerId() || undefined
  for (const sample of SAMPLE_CASES) {
    await saveCard({ ...sample, placeholders: true }, undefined, reviewerId)
  }
}

async function backfillLegacyEmptyCases(rows: CardRecord[]): Promise<boolean> {
  let upgraded = false
  for (const rec of rows) {
    const idx = LEGACY_CASE_TITLES.indexOf(rec.title)
    if (
      idx >= 0 &&
      idx < SAMPLE_CASES.length &&
      !rec.model.brand &&
      !rec.model.spec &&
      !rec.model.body &&
      rec.model.stars === 0 &&
      !rec.model.pill
    ) {
      await saveCard({ ...SAMPLE_CASES[idx], placeholders: true }, rec.id, rec.reviewerId)
      upgraded = true
    }
  }
  return upgraded
}

export default function Library({
  onOpen,
  onStartOnboarding,
}: {
  onOpen: (rec?: CardRecord, opts?: { prefillBrand?: string }) => void
  onStartOnboarding?: (existing?: ReviewerRecord | null) => void
}) {
  const [cards, setCards] = useState<CardRecord[] | null>(null)
  const [brands, setBrands] = useState<BrandRecord[]>([])
  const [viewMode, setViewModeState] = useState<LibraryViewMode>(() => getLibraryViewMode())
  const [activeBrandKey, setActiveBrandKeyState] = useState<string | null>(() => rememberedBrandKey)
  const setActiveBrandKey = (next: string | null) => {
    rememberedBrandKey = next
    setActiveBrandKeyState(next)
  }
  const [searchQuery, setSearchQuery] = useState('')
  const [brandManage, setBrandManage] = useState<BrandManageTarget | null>(null)
  const [draftKeys, setDraftKeys] = useState<Set<string>>(() => new Set())
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const toggleCardMenu = (id: string) => setMenuFor((cur) => (cur === id ? null : id))
  const [settingsView, setSettingsView] = useState<'menu' | 'palette' | null>(() =>
    new URLSearchParams(window.location.search).get('menu') === '1' ? 'menu' : null,
  )
  const [pressingKey, setPressingKey] = useState<string | null>(null)
  const pressTimerRef = useRef<number | null>(null)
  const pressStartRef = useRef<{ x: number; y: number; key: string } | null>(null)
  const suppressNextClickRef = useRef<string | null>(null)

  const armReleaseClickAbsorber = () => {
    const cleanups: (() => void)[] = []
    const onPointerDone = (upEv: globalThis.PointerEvent) => {
      const upX = upEv.clientX
      const upY = upEv.clientY
      const swallowClick = (ev: globalThis.MouseEvent) => {
        // 仅吞掉松手原位（±24px）补发的 click，避免误吞用户随后点向别处的操作
        const dist = Math.hypot(ev.clientX - upX, ev.clientY - upY)
        if (dist <= 24) {
          ev.stopPropagation()
          ev.preventDefault()
          suppressNextClickRef.current = null
          window.removeEventListener('click', swallowClick, true)
          window.clearTimeout(expireTimer)
        }
      }
      window.addEventListener('click', swallowClick, true)
      const expireTimer = window.setTimeout(() => {
        suppressNextClickRef.current = null
        window.removeEventListener('click', swallowClick, true)
      }, 220)
      cleanups.push(() => {
        window.clearTimeout(expireTimer)
        window.removeEventListener('click', swallowClick, true)
      })
      window.removeEventListener('pointerup', onPointerDone, true)
      window.removeEventListener('pointercancel', onPointerDone, true)
    }
    window.addEventListener('pointerup', onPointerDone, { capture: true, once: true })
    window.addEventListener('pointercancel', onPointerDone, { capture: true, once: true })
    window.setTimeout(() => {
      window.removeEventListener('pointerup', onPointerDone, true)
      window.removeEventListener('pointercancel', onPointerDone, true)
      for (const fn of cleanups) fn()
    }, 3000)
  }
  const [draftOnly, setDraftOnly] = useState(false)
  const [pendingTrash, setPendingTrash] = useState<CardRecord | null>(null)
  const [trashOpen, setTrashOpen] = useState(
    () => new URLSearchParams(window.location.search).get('trash') === '1',
  )
  const [trashN, setTrashN] = useState(0)
  const [picker, setPicker] = useState<{ kind: 'restore' | 'assign'; rec: CardRecord } | null>(null)

  const [err, setErr] = useState('')
  const [activeId, setActiveId] = useState(() => getActiveReviewerId())
  const [reviewers, setReviewers] = useState<ReviewerRecord[]>([])
  const [reviewersReady, setReviewersReady] = useState(false)
  const autoOnboardingChecked = useRef(false)
  const [whoOpen, setWhoOpen] = useState(
    () => new URLSearchParams(window.location.search).get('who') === '1',
  )
  const [exportingId, setExportingId] = useState<string | null>(null)
  const [exported, setExported] = useState<ExportedCard | null>(null)
  const [toast, setToast] = useState('')
  const { spec: shellTheme, canvasPalette, savedCustom } = useShellTheme()
  const activeToneLabel = useMemo(() => {
    const matched = SHELL_TONES.find((t) => t.id === shellTheme.id)
    if (matched) return matched.label
    if (
      savedCustom &&
      shellTheme.bg === savedCustom.bg &&
      shellTheme.accent === savedCustom.accent &&
      shellTheme.surfaceOverride === savedCustom.surfaceOverride &&
      shellTheme.inkOverride === savedCustom.inkOverride
    ) {
      return '我的预设'
    }
    return '自定义配色'
  }, [shellTheme, savedCustom])

  const showToast = (msg: string) => {
    if (nativeToast(msg)) return
    setToast(msg)
    window.setTimeout(() => setToast(''), 1800)
  }

  const loadReviewers = () => {
    listReviewersSafe()
      .then((rows) => {
        setReviewers(rows)
        setReviewersReady(true)
      })
      .catch(() => {
        setReviewers([])
        setReviewersReady(true)
      })
  }

  useEffect(() => {
    const qs = new URLSearchParams(window.location.search)
    const seedParam = qs.get('seed')
    const activeParam = qs.get('active')

    const boot = async () => {
      if (seedParam === 'demo') {
        const rv = await saveReviewerSafe({ name: '示例评测人' })
        setActiveReviewerId(rv.id)
        setActiveId(rv.id)
        const base = createDemoCardModel({ reviewerName: rv.name })
        for (const t of ['EarCard Studio 01', 'EarCard Air 02', 'EarCard Monitor 03']) {
          await saveCard({ ...base, title: t }, undefined, rv.id)
        }
      }
      if (seedParam === 'trash') {
        const rv = await saveReviewerSafe({ name: '示例评测人' })
        setActiveReviewerId(rv.id)
        setActiveId(rv.id)
        const base = createDemoCardModel({ reviewerName: rv.name })
        const a = await saveCard({ ...base, title: '待删除的卡' }, undefined, rv.id)
        await saveCard({ ...base, title: '还留着的卡' }, undefined, rv.id)
        const t = await trashCardSafe(a.id, '示例评测人').then(() => listTrashSafe())
        if (new URLSearchParams(window.location.search).get('pick') === '1' && t[0]) {
          setPicker({ kind: 'restore', rec: t[0] })
        }
      }
      if (seedParam === 'profiles') {
        await Promise.all([
          saveReviewerSafe({ name: '示例评测人 A', avatarUrl: undefined }),
          saveReviewerSafe({ name: '示例评测人 B', avatarUrl: undefined }),
        ])
      }
      if (activeParam) {
        const id = activeParam === 'all' ? '' : activeParam
        setActiveReviewerId(id)
        setActiveId(id)
      }
      loadReviewers()
      reload()
    }
    boot()
  }, [])

  const [pfOpen, setPfOpen] = useState(
    () => new URLSearchParams(window.location.search).get('profiles') === '1',
  )

  const reload = () => {
    const timer = window.setTimeout(() => setErr('IndexedDB 无响应（可能是无头浏览器的存储限制）'), 4000)
    listCards()
      .then((rows) => {
        window.clearTimeout(timer)
        setCards(rows)
        syncBrandsFromCardsSafe()
          .then((bRows) => setBrands(bRows))
          .catch(() => undefined)
        listTrashSafe()
          .then((t) => setTrashN(t.length))
          .catch(() => setTrashN(0))
        listDraftKeysSafe()
          .then((keys) => setDraftKeys(new Set(keys)))
          .catch(() => setDraftKeys(new Set()))
      })
      .catch((e) => {
        window.clearTimeout(timer)
        setErr(String(e))
        setCards([])
      })
  }

  useEffect(() => {
    const seedParam = new URLSearchParams(window.location.search).get('seed') ?? '0'
    if (seedParam === 'cases') {
      listCards()
        .then(async (rows) => {
          if (!rows.length) await createCaseCards()
          else await backfillLegacyEmptyCases(rows)
        })
        .then(() => reload())
        .catch(() => reload())
      return
    }
    const seeded = Number(seedParam)
    if (seeded >= 1) {
      listCards()
        .then(async (rows) => {
          if (rows.length) return
          for (let i = 0; i < Math.min(seeded, 6); i++) {
            const theme = i % 2 ? 'dark' : 'light'
            await saveCard(
              createDemoCardModel({
                reviewerName: '示例评测人',
                theme,
                variant: i,
                overrides: {
                  title: `示例评测 ${i + 1}`,
                  placeholders: false,
                },
              }),
            )
          }
        })
        .then(() => reload())
        .catch(() => reload())
      return
    }
    listCards()
      .then(async (rows) => {
        if (await backfillLegacyEmptyCases(rows)) reload()
      })
      .catch(() => undefined)
    reload()
  }, [])

  const confirmTrash = async (rec: CardRecord) => {
    const rvName = reviewers.find((r) => r.id === rec.reviewerId)?.name
    await trashCardSafe(rec.id, rvName)
    setPendingTrash(null)
    setMenuFor(null)
    reload()
  }

  const dup = async (rec: CardRecord) => {
    await duplicateCard(rec.id)
    setMenuFor(null)
    reload()
  }

  const quickExport = async (rec: CardRecord) => {
    if (exportingId) return
    setExportingId(rec.id)
    try {
      const exp = await prepareExport(rec.model, rec.model.ratio, canvasPalette)
      setMenuFor(null)
      setExported(exp)
    } catch (e) {
      showToast(`导出失败：${(e as Error).message}`)
    } finally {
      setExportingId(null)
    }
  }

  const active = reviewers.find((r) => r.id === activeId)
  const shown = (cards ?? []).filter((c) => {
    if (draftOnly && !draftKeys.has(`card:${c.id}`)) return false
    if (!activeId) return true
    if (c.reviewerId === activeId) return true
    if (!c.reviewerId && active && (c.model.reviewer?.name ?? '').trim() === active.name.trim()) {
      return true
    }
    return false
  })
  const cardDraftCount = shown.filter((c) => draftKeys.has(`card:${c.id}`)).length
  const hasNewDraft = draftKeys.has(`new:${activeId}`)

  const brandMap = useMemo(() => new Map(brands.map((b) => [b.id, b])), [brands])

  const trimmedQuery = searchQuery.trim().toLowerCase()
  const searchHits = useMemo(() => {
    if (!trimmedQuery) return []
    return shown.filter((rec) => {
      const linked = rec.brandId ? brandMap.get(rec.brandId) : undefined
      const linkedPreset = findBrandPreset(
        linked?.name || linked?.zhName || linked?.enName || rec.model.hpBrand,
      )
      const haystack = [
        rec.title,
        linked?.name ?? '',
        linked?.zhName ?? '',
        linked?.enName ?? '',
        linkedPreset?.zhName ?? '',
        linkedPreset?.enName ?? '',
        ...(linkedPreset?.aliases ?? []),
        rec.model.hpBrand ?? '',
        rec.model.hpModel ?? '',
        rec.model.spec ?? '',
        rec.model.body ?? '',
        ...rec.model.params.flatMap((p) => [p.value, p.primary ?? '', ...(p.extras ?? [])]),
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(trimmedQuery)
    })
  }, [trimmedQuery, shown, brandMap])

  const brandGroups = useMemo(() => {
    const groups: {
      key: string
      brand?: BrandRecord
      name: string
      uncategorized?: boolean
      cards: CardRecord[]
      latestAt: number
      avgScore: string
    }[] = []
    const calcAvg = (list: CardRecord[]) => {
      const rated = list.filter((c) => c.model.stars > 0)
      if (!rated.length) return ''
      const sum = rated.reduce((acc, c) => acc + c.model.stars, 0)
      return (sum / rated.length).toFixed(1)
    }

    for (const b of brands) {
      const list = shown.filter((c) => c.brandId === b.id)
      if (!list.length) continue
      groups.push({
        key: b.id,
        brand: b,
        name: b.name,
        cards: list,
        latestAt: list[0].updatedAt,
        avgScore: calcAvg(list),
      })
    }
    groups.sort((a, b) => b.latestAt - a.latestAt)

    const uncat = shown.filter((c) => !c.brandId || !brandMap.has(c.brandId))
    if (uncat.length) {
      groups.push({
        key: '__uncat__',
        name: '未分类',
        uncategorized: true,
        cards: uncat,
        latestAt: uncat[0].updatedAt,
        avgScore: calcAvg(uncat),
      })
    }
    return groups
  }, [brands, shown, brandMap])

  const activeBrandGroup = useMemo(
    () => (activeBrandKey ? brandGroups.find((g) => g.key === activeBrandKey) ?? null : null),
    [activeBrandKey, brandGroups],
  )

  const switchViewMode = (next: LibraryViewMode) => {
    setViewModeState(next)
    setLibraryViewMode(next)
    setMenuFor(null)
    if (next !== 'brand-dir') setActiveBrandKey(null)
  }

  const clearLongPress = () => {
    if (pressTimerRef.current !== null) {
      window.clearTimeout(pressTimerRef.current)
      pressTimerRef.current = null
    }
    pressStartRef.current = null
    setPressingKey(null)
  }

  useEffect(() => () => clearLongPress(), [])

  const openDirBrandManage = (groupKey: string, brand?: BrandRecord) => {
    if (!brand || groupKey === '__uncat__') {
      showToast('「未分类」为系统兜底分组，无需管理')
      return
    }
    setMenuFor(null)
    setBrandManage({ mode: 'single', brandId: brand.id })
  }

  const makeDirPressHandlers = (groupKey: string, brand?: BrandRecord) => {
    const key = `dir:${groupKey}`
    return {
      onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return
        clearLongPress()
        pressStartRef.current = { x: e.clientX, y: e.clientY, key }
        setPressingKey(key)
        pressTimerRef.current = window.setTimeout(() => {
          pressTimerRef.current = null
          pressStartRef.current = null
          setPressingKey(null)
          suppressNextClickRef.current = key
          armReleaseClickAbsorber()
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(12)
          }
          openDirBrandManage(groupKey, brand)
        }, LONG_PRESS_MS)
      },
      onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
        const start = pressStartRef.current
        if (!start || start.key !== key) return
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_CANCEL_PX) {
          clearLongPress()
        }
      },
      onPointerUp: () => clearLongPress(),
      onPointerCancel: () => clearLongPress(),
      onContextMenu: (e: MouseEvent<HTMLButtonElement>) => {
        e.preventDefault()
        clearLongPress()
        openDirBrandManage(groupKey, brand)
      },
      onClick: () => {
        if (suppressNextClickRef.current === key) {
          suppressNextClickRef.current = null
          return
        }
        setMenuFor(null)
        setActiveBrandKey(groupKey)
      },
    }
  }

  const makeCardPressHandlers = (rec: CardRecord) => {
    const key = `card:${rec.id}`
    return {
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (menuFor === rec.id) return
        if (e.pointerType === 'mouse' && e.button !== 0) return
        const target = e.target as HTMLElement | null
        if (target?.closest('.libMore, .cardScrim')) return
        clearLongPress()
        pressStartRef.current = { x: e.clientX, y: e.clientY, key }
        setPressingKey(key)
        pressTimerRef.current = window.setTimeout(() => {
          pressTimerRef.current = null
          pressStartRef.current = null
          setPressingKey(null)
          suppressNextClickRef.current = key
          armReleaseClickAbsorber()
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(12)
          }
          setMenuFor(rec.id)
        }, LONG_PRESS_MS)
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const start = pressStartRef.current
        if (!start || start.key !== key) return
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > MOVE_CANCEL_PX) {
          clearLongPress()
        }
      },
      onPointerUp: () => clearLongPress(),
      onPointerCancel: () => clearLongPress(),
      onContextMenu: (e: MouseEvent<HTMLElement>) => {
        const target = e.target as HTMLElement | null
        if (target?.closest('.cardScrim')) return
        e.preventDefault()
        clearLongPress()
        setMenuFor(rec.id)
      },
      onClickCapture: (e: MouseEvent<HTMLElement>) => {
        if (suppressNextClickRef.current === key) {
          e.stopPropagation()
          e.preventDefault()
          suppressNextClickRef.current = null
        }
      },
    }
  }

  const openNewCard = () => {
    if (viewMode === 'brand-dir' && activeBrandGroup?.brand) {
      onOpen(undefined, { prefillBrand: activeBrandGroup.brand.name })
      return
    }
    onOpen()
  }

  useEffect(() => {
    if (autoOnboardingChecked.current || cards === null || !reviewersReady) return
    autoOnboardingChecked.current = true
    if (
      shouldAutoStartOnboarding({
        cardsCount: cards.length,
        reviewersCount: reviewers.length,
        search: window.location.search,
      })
    ) {
      onStartOnboarding?.(null)
    }
  }, [cards, reviewers.length, reviewersReady, onStartOnboarding])

  const firstShownId = shown[0]?.id
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('cardmenu') !== '1') return
    if (!firstShownId) return
    setMenuFor(firstShownId)
  }, [firstShownId])

  const renderCard = (rec: CardRecord) => {
    const owner = reviewers.find((r) => r.id === rec.reviewerId)
    const fallbackName = (rec.model.reviewer?.name ?? '').trim()
    const ownerName = owner ? owner.name || '未命名' : fallbackName
    const ownerAvatar = owner?.avatarUrl || (!owner ? rec.model.reviewer?.avatarUrl : undefined)
    const showOwner = !activeId && Boolean(ownerName)
    const hasDraft = draftKeys.has(`card:${rec.id}`)
    const score = rec.model.stars > 0 ? (Math.round(rec.model.stars * 10) / 10).toFixed(1) : ''
    const priceText = formatPrice(rec.model.price)
    const isCardPressing = pressingKey === `card:${rec.id}`
    const cardClass = [
      'libCard',
      hasDraft ? 'isDraft' : '',
      isCardPressing ? 'isCardPressing' : '',
    ]
      .filter(Boolean)
      .join(' ')

    return (
      <article key={rec.id} className={cardClass} {...makeCardPressHandlers(rec)}>
        {hasDraft ? <span className="libDraftRail" aria-hidden="true" /> : null}
        <button
          className="libCover"
          onClick={() => onOpen(rec)}
          aria-label={`打开 ${rec.title}`}
          style={
            rec.model.coverUrl
              ? { backgroundImage: `url("${rec.model.coverUrl}")` }
              : { background: PALETTES[rec.model.theme].bg }
          }
        />
        <div className={menuFor === rec.id ? 'libCardFoot scrimOpen' : 'libCardFoot'}>
          <div className="libBar" onClick={() => onOpen(rec)}>
            <div className="libTitleCol">
              <div className="libName" title={rec.title}>
                {rec.title}
              </div>
              {rec.model.spec ? <div className="libSpec">{rec.model.spec}</div> : null}
            </div>
            <div className="libPriceCol">
              {priceText ? <span className="libPrice">{priceText}</span> : null}
              <button
                className="libMore"
                aria-label="更多操作"
                aria-expanded={menuFor === rec.id}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  toggleCardMenu(rec.id)
                }}
              >
                <MoreDotsIcon />
              </button>
            </div>
          </div>
          <div className="libMeterRail" onClick={() => onOpen(rec)}>
            <div className="libMeterLeft">
              <EqScoreBars
                stars={rec.model.stars}
                height={14}
                barWidth={3.5}
                gap={2.5}
                accent="var(--lib-accent)"
                trackColor="var(--hairline)"
              />
              <span className="libMeterScore">
                <span className={score ? 'libMeterVal' : 'libMeterVal empty'}>{score || '—'}</span>
                <span className="libMeterDenom"> / 5</span>
              </span>
            </div>
            <div className="libMeterMeta">
              {hasDraft ? (
                <>
                  <span className="libDraftTag">
                    <span className="libDraftDot" aria-hidden="true" />
                    草稿
                  </span>
                  <span className="libSep">·</span>
                </>
              ) : null}
              {showOwner ? (
                <span className="libOwner">
                  {ownerAvatar ? (
                    <img className="libOwnerAv" src={ownerAvatar} alt="" />
                  ) : (
                    <span className="libOwnerAv ph">{ownerName.slice(0, 1)}</span>
                  )}
                  <span className="libOwnerName">{ownerName}</span>
                  <span className="libSep">·</span>
                </span>
              ) : null}
              <span className="libTime">{fmtShortDate(rec.updatedAt)}</span>
            </div>
          </div>
          <div
            className={menuFor === rec.id ? 'cardScrim open' : 'cardScrim'}
            role="dialog"
            aria-label="卡片操作"
            aria-hidden={menuFor !== rec.id}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cardScrimHead">
              <div className="cardScrimMeta">
                <div className="cardScrimTitle">{rec.title}</div>
                <div className="cardScrimSub">
                  快捷操作 · {rec.model.theme === 'dark' ? '深色卡片' : '浅色卡片'}
                </div>
              </div>
              <button
                type="button"
                className="cardScrimClose"
                aria-label={`关闭操作 ${rec.title}`}
                tabIndex={menuFor === rec.id ? 0 : -1}
                onClick={() => setMenuFor(null)}
              >
                ×
              </button>
            </div>
            <div className="cardScrimActs">
              <button
                type="button"
                className="cardScrimBtn"
                tabIndex={menuFor === rec.id ? 0 : -1}
                onClick={() => void dup(rec)}
              >
                <span className="cardScrimDot" aria-hidden="true" />
                复制
              </button>
              <button
                type="button"
                className="cardScrimBtn accent"
                disabled={exportingId === rec.id}
                tabIndex={menuFor === rec.id ? 0 : -1}
                onClick={() => void quickExport(rec)}
              >
                {exportingId === rec.id ? (
                  <EqLoaderBars animating accent="currentColor" height={12} />
                ) : (
                  <span className="cardScrimDot" aria-hidden="true" />
                )}
                {exportingId === rec.id ? '导出中' : '导出'}
              </button>
              <button
                type="button"
                className="cardScrimBtn"
                tabIndex={menuFor === rec.id ? 0 : -1}
                onClick={() => {
                  setMenuFor(null)
                  setPicker({ kind: 'assign', rec })
                }}
              >
                <span className="cardScrimDot" aria-hidden="true" />
                归属
              </button>
              <button
                type="button"
                className="cardScrimBtn danger"
                tabIndex={menuFor === rec.id ? 0 : -1}
                onClick={() => {
                  setMenuFor(null)
                  setPendingTrash(rec)
                }}
              >
                <span className="cardScrimDot" aria-hidden="true" />
                删除
              </button>
            </div>
          </div>
        </div>
      </article>
    )
  }

  return (
    <div
      className="lib"
      onClick={() => {
        if (suppressNextClickRef.current) {
          suppressNextClickRef.current = null
          return
        }
        if (menuFor) setMenuFor(null)
      }}
      ref={(el) => {
        if (el && new URLSearchParams(window.location.search).get('scroll') === 'bottom') {
          requestAnimationFrame(() => el.scrollTo({ top: el.scrollHeight }))
        }
      }}
    >
      {toast ? <div className="dockToast">{toast}</div> : null}
      <header className="libHead">
        <button className="libWho" onClick={() => setWhoOpen(true)} aria-label="切换评测人">
          {active ? (
            active.avatarUrl ? (
              <img className="libWhoAv" src={active.avatarUrl} alt="" />
            ) : (
              <span className="libWhoAv libWhoPh">{(active.name || '·').slice(0, 1)}</span>
            )
          ) : null}
          <span className="libWhoText">
            <span className="libWhoTitleRow">
              <span className="libTitle">{active ? active.name || '未命名评测人' : '全部评测人'}</span>
              <span className="libWhoChev" aria-hidden="true">
                <ChevronDownIcon size={13} />
              </span>
            </span>
            <span className="libSub">
              {err
                ? err
                : cards
                  ? `${shown.length} 张${brands.length > 0 ? ` · ${brands.length} 品牌` : ''}${draftOnly ? ' · 仅草稿' : cardDraftCount > 0 ? ` · ${cardDraftCount} 份草稿` : ''}`
                  : '读取中…'}
            </span>
          </span>
        </button>
        <div className="libHeadBtns">
          <button
            type="button"
            className="libGhost libSettingsBtn"
            aria-label="打开设置"
            aria-expanded={settingsView !== null}
            onClick={(e) => {
              e.stopPropagation()
              setSettingsView('menu')
            }}
          >
            设置
          </button>
          <button type="button" className="libNew" onClick={openNewCard}>
            <span className="libNewDot" aria-hidden="true" />
            <span>{hasNewDraft ? '继续草稿' : '新建'}</span>
          </button>
        </div>
      </header>

      {cards && cards.length > 0 ? (
        <div className="libToolsSlot">
          <div className="libSearchBox">
            <SearchIcon size={14} />
            <input
              type="search"
              className="libSearchInput"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索型号、品牌、规格或听感…"
              aria-label="搜索卡片"
            />
            {searchQuery ? (
              <button
                type="button"
                className="libSearchClear"
                onClick={() => setSearchQuery('')}
                aria-label="清除搜索"
              >
                ×
              </button>
            ) : null}
          </div>
          <div className="libModeSeg" role="tablist" aria-label="看卡方式">
            {(
              [
                ['time', '按时间'],
                ['brand-flat', '品牌分组'],
                ['brand-dir', '品牌目录'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                role="tab"
                data-lib-mode={mode}
                aria-selected={viewMode === mode}
                className={viewMode === mode ? 'libModeBtn on' : 'libModeBtn'}
                onClick={() => switchViewMode(mode)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {cards && cards.length === 0 ? (
        <div className="libEmpty">
          <div className="libEmptyArt" aria-hidden="true" />
          <div className="libEmptyTitle">还没有卡片</div>
          <div className="libEmptyText">点右上角「新建」写卡，或先走一遍 20 秒新手引导。</div>
          <div className="libEmptyBtns">
            <button className="libNew" onClick={openNewCard}>
              <span className="libNewDot" aria-hidden="true" />
              <span>{hasNewDraft ? '继续新建草稿' : '新建评测卡'}</span>
            </button>
            {onStartOnboarding ? (
              <button
                type="button"
                className="libSample"
                onClick={() => onStartOnboarding(active ?? reviewers[0] ?? null)}
              >
                查看新手引导
              </button>
            ) : null}
          </div>
        </div>
      ) : trimmedQuery ? (
        <>
          <div className="libBrandContextBar">
            <div className="libBrandContextTitle">
              <span>搜索结果</span>
              <span className="libBrandContextCount">{searchHits.length} 张</span>
            </div>
          </div>
          {searchHits.length ? (
            <div className="libGrid">{searchHits.map(renderCard)}</div>
          ) : (
            <div className="libEmptySearch">
              <div>没有找到包含「{searchQuery.trim()}」的卡片</div>
              <button
                type="button"
                className="btn ghost tiny"
                onClick={() => setSearchQuery('')}
              >
                清空搜索词
              </button>
            </div>
          )}
        </>
      ) : cards && cards.length > 0 && shown.length === 0 ? (
        <div className="libEmptySearch">
          <div>{draftOnly ? '当前没有未完成草稿' : '当前评测人还没有卡片'}</div>
        </div>
      ) : viewMode === 'time' ? (
        <div className="libGrid">{shown.map(renderCard)}</div>
      ) : viewMode === 'brand-flat' ? (
        <div className="libBrandGroupList">
          {brandGroups.map((g) => (
            <section key={g.key} className="libBrandGroupSec">
              <div className="libBrandGroupHead">
                <span className={g.uncategorized ? 'libBrandGroupName uncat' : 'libBrandGroupName'}>
                  {g.name}
                </span>
                <span className="libBrandGroupMeta">
                  {g.cards.length} 张{g.avgScore ? ` · 均分 ${g.avgScore}` : ''}
                </span>
              </div>
              <div className="libGrid">{g.cards.map(renderCard)}</div>
            </section>
          ))}
        </div>
      ) : activeBrandGroup ? (
        <>
          <div className="libBrandContextBar">
            <button
              type="button"
              className="libBrandBackBtn"
              onClick={() => setActiveBrandKey(null)}
            >
              ‹ 全部品牌
            </button>
            <div className="libBrandContextTitle">
              <span className="libBrandContextName">{activeBrandGroup.name}</span>
              <span className="libBrandContextCount">{activeBrandGroup.cards.length} 张</span>
            </div>
            {activeBrandGroup.brand ? (
              <button
                type="button"
                className="libBrandManageBtn"
                onClick={() => setBrandManage({ mode: 'single', brandId: activeBrandGroup.brand!.id })}
              >
                管理
              </button>
            ) : null}
          </div>
          <div className="libGrid">{activeBrandGroup.cards.map(renderCard)}</div>
        </>
      ) : (
        <>
          <div className="libBrandDirList">
            {brandGroups.map((g) => {
              const latestCover = g.cards[0]?.model.coverUrl
              const latestTheme = g.cards[0]?.model.theme ?? 'light'
              return (
                <button
                  key={g.key}
                  type="button"
                  data-brand-dir-key={g.key}
                  className={pressingKey === `dir:${g.key}` ? 'libBrandDirRow isPressing' : 'libBrandDirRow'}
                  {...makeDirPressHandlers(g.key, g.brand)}
                >
                  <span
                    className="libBrandDirThumb"
                    aria-hidden="true"
                    style={
                      latestCover
                        ? { backgroundImage: `url("${latestCover}")` }
                        : { background: PALETTES[latestTheme].bg }
                    }
                  />
                  <span className="libBrandDirInfo">
                    <span className={g.uncategorized ? 'libBrandDirName uncat' : 'libBrandDirName'}>
                      {g.name}
                    </span>
                    <span className="libBrandDirSub">
                      最近 {fmtShortDate(g.latestAt)}
                      {g.avgScore ? ` · 均分 ${g.avgScore}` : ''}
                    </span>
                  </span>
                  <span className="libBrandDirCount">{g.cards.length} 张 ›</span>
                </button>
              )
            })}
          </div>
          <div className="libBrandDirHint">轻点查看卡片 · 长按品牌可设置中英文名、合并或删除</div>
        </>
      )}

      {trashOpen ? (
        <TrashPanel
          refreshKey={trashN}
          onClose={() => {
            setTrashOpen(false)
            reload()
          }}
          onEmpty={async () => {
            await emptyTrashSafe()
            reload()
          }}
          onRestore={(rec) => setPicker({ kind: 'restore', rec })}
        />
      ) : null}

      {picker ? (
        <ReviewerPick
          title={picker.kind === 'restore' ? '恢复到哪个评测人？' : '改归属到哪个评测人？'}
          hint={picker.kind === 'restore' ? '恢复的卡必须重新选择一个归属' : '只改归属，卡片内容不变'}
          onClose={() => setPicker(null)}
          onPick={async (rv) => {
            if (picker.kind === 'restore') await restoreCardSafe(picker.rec.id, rv.id)
            else await setCardReviewerSafe(picker.rec.id, rv.id)
            setPicker(null)
            setTrashOpen(false)
            loadReviewers()
            reload()
          }}
        />
      ) : null}

      {pfOpen ? (
        <Profiles
          onClose={() => {
            setPfOpen(false)
            loadReviewers()
            reload()
          }}
        />
      ) : null}

      {whoOpen ? (
        <div className="whoBack" onClick={() => setWhoOpen(false)}>
          <div className="pfPanel whoSheetPanel" role="dialog" aria-modal="true" aria-label="切换评测人" onClick={(e) => e.stopPropagation()}>
            <div className="sheetGrab" />
            <div className="pfHead">
              <div>
                <div className="pfTitle">切换评测人</div>
                <div className="pfSub">选择要查看的身份筛选</div>
              </div>
              <button type="button" className="btn ghost tiny" onClick={() => setWhoOpen(false)}>
                完成
              </button>
            </div>
            <div className="pfRows">
              <button
                type="button"
                className={`whoRow ${activeId ? '' : 'on'}`}
                onClick={() => {
                  setActiveId('')
                  setActiveReviewerId('')
                  setWhoOpen(false)
                }}
              >
                <span className="whoName">全部评测人</span>
                <span className="whoSub">{cards ? `${cards.length} 张` : '所有身份的卡'}</span>
              </button>
              {reviewers.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className={`whoRow ${activeId === r.id ? 'on' : ''}`}
                  onClick={() => {
                    setActiveId(r.id)
                    setActiveReviewerId(r.id)
                    setWhoOpen(false)
                  }}
                >
                  {r.avatarUrl ? (
                    <img className="whoAv" src={r.avatarUrl} alt="" />
                  ) : (
                    <span className="whoAv">{(r.name || '·').slice(0, 1)}</span>
                  )}
                  <span className="whoName">{r.name || '未命名评测人'}</span>
                  <span className="whoSub">{reviewers.length ? '本机档案' : ''}</span>
                </button>
              ))}
              <button
                type="button"
                className="whoRow whoNew"
                onClick={() => {
                  setWhoOpen(false)
                  setPfOpen(true)
                }}
              >
                ＋ 新建或管理评测人档案
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {exported ? (
        <div className="whoBack" onClick={() => setExported(null)}>
          <div className="pfPanel expPanel" role="dialog" aria-label="导出完成" onClick={(e) => e.stopPropagation()}>
            <div className="pfHead">
              <div>
                <div className="pfTitle">导出完成</div>
                <div className="pfSub">{exported.name} · 1080px 宽 PNG</div>
              </div>
              <button className="btn ghost" onClick={() => setExported(null)}>
                关闭
              </button>
            </div>
            <div className="expPreview">
              <img src={exported.data} alt="导出预览" />
            </div>
            <div className="expActs">
              <button
                className="btn"
                onClick={() => {
                  void shareExport(exported).catch(() => showToast('分享未完成'))
                }}
              >
                分享
              </button>
              {isNative() ? (
                exported.gallery ? (
                  <span className="expDone">已存入相册</span>
                ) : (
                  <button
                    className="btn ghost"
                    onClick={() => {
                      void saveToGallery(exported)
                        .then((ok) => {
                          setExported({ ...exported, gallery: ok })
                          showToast(ok ? '已保存到相册' : '保存到相册失败')
                        })
                        .catch((e) => showToast(`保存失败：${(e as Error).message}`))
                    }}
                  >
                    保存到相册
                  </button>
                )
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {settingsView ? (
        <div
          className="whoBack"
          onClick={() => setSettingsView(null)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setSettingsView(null)
          }}
        >
          <div
            className={settingsView === 'palette' ? 'pfPanel themeSheetPanel' : 'pfPanel settingsSheetPanel'}
            role="dialog"
            aria-modal="true"
            aria-label={settingsView === 'palette' ? '外观与配色' : '设置'}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheetGrab" />
            {settingsView === 'menu' ? (
              <>
                <div className="pfHead">
                  <div>
                    <div className="pfTitle">设置</div>
                    <div className="pfSub">外观配色、评测人档案与回收站</div>
                  </div>
                  <button type="button" className="btn ghost tiny" onClick={() => setSettingsView(null)}>
                    完成
                  </button>
                </div>
                <div className="setGroup">
                  <button
                    type="button"
                    className="setRow setPaletteRow"
                    onClick={() => setSettingsView('palette')}
                  >
                    <span className="setRowMain">
                      <span className="setIconBox" aria-hidden="true">
                        <PaletteIcon size={15} />
                      </span>
                      <span className="setRowText">
                        <span className="setRowTitle">外观与配色</span>
                        <span className="setRowSub">当前：{activeToneLabel}</span>
                      </span>
                    </span>
                    <span className="setRowRight">
                      <span
                        className="libToneSwatch"
                        aria-hidden="true"
                        style={{
                          background: `linear-gradient(135deg, ${shellTheme.bg} 50%, ${shellTheme.accent} 50%)`,
                        }}
                      />
                      <span className="setChev" aria-hidden="true">›</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className="setRow"
                    onClick={() => {
                      setSettingsView(null)
                      setPfOpen(true)
                    }}
                  >
                    <span className="setRowText">
                      <span className="setRowTitle">评测人档案与切换</span>
                      <span className="setRowSub">{reviewers.length} 个本机档案 · 管理与编辑</span>
                    </span>
                    <span className="setRowRight setRowAction">打开 ›</span>
                  </button>
                  <button
                    type="button"
                    className="setRow setBrandsRow"
                    onClick={() => {
                      setSettingsView(null)
                      setBrandManage({ mode: 'all' })
                    }}
                  >
                    <span className="setRowText">
                      <span className="setRowTitle">品牌库管理</span>
                      <span className="setRowSub">{brands.length} 个品牌 · 中英文名与合并</span>
                    </span>
                    <span className="setRowRight setRowAction">管理 ›</span>
                  </button>
                  <button
                    type="button"
                    className="setRow"
                    onClick={() => {
                      setSettingsView(null)
                      setTrashOpen(true)
                    }}
                  >
                    <span className="setRowText">
                      <span className="setRowTitle">回收站</span>
                      <span className="setRowSub">支持单卡恢复或清空</span>
                    </span>
                    <span className="setBadge">{trashN} 张</span>
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draftOnly}
                    className="setRow"
                    onClick={() => setDraftOnly((v) => !v)}
                  >
                    <span className="setRowText">
                      <span className="setRowTitle">仅看未完成草稿</span>
                      <span className="setRowSub">快速继续编辑中断的评测卡</span>
                    </span>
                    <span className={draftOnly ? 'setSwitch on' : 'setSwitch'} aria-hidden="true">
                      <span className="setSwitchThumb" />
                    </span>
                  </button>
                  {onStartOnboarding ? (
                    <button
                      type="button"
                      className="setRow setOnboardingRow"
                      onClick={() => {
                        setSettingsView(null)
                        onStartOnboarding(active ?? reviewers[0] ?? null)
                      }}
                    >
                      <span className="setRowText">
                        <span className="setRowTitle">新手引导</span>
                        <span className="setRowSub">建评测人 · 认识画布与导出</span>
                      </span>
                      <span className="setRowRight setRowAction">打开 ›</span>
                    </button>
                  ) : null}
                </div>
              </>
            ) : (
              <>
                <div className="pfHead">
                  <div className="pfHeadLeft">
                    <button
                      type="button"
                      className="btn ghost tiny setBackBtn"
                      onClick={() => setSettingsView('menu')}
                    >
                      ‹ 设置
                    </button>
                    <div>
                      <div className="pfTitle">外观与配色</div>
                      <div className="pfSub">自由调色盘 · 即时同步卡片库与长图</div>
                    </div>
                  </div>
                  <button type="button" className="btn ghost tiny" onClick={() => setSettingsView(null)}>
                    完成
                  </button>
                </div>
                <ThemePaletteBody />
              </>
            )}
          </div>
        </div>
      ) : null}

      <BrandManageSheet
        target={brandManage}
        brands={brands}
        cards={cards ?? []}
        onSwitchTarget={(next) => setBrandManage(next)}
        onClose={() => setBrandManage(null)}
        onChanged={(msg, opts) => {
          showToast(msg)
          if (opts?.removedBrandId && activeBrandKey === opts.removedBrandId) {
            setActiveBrandKey(null)
          }
          if (opts?.mergedFromId && activeBrandKey === opts.mergedFromId) {
            setActiveBrandKey(opts.mergedIntoId ?? null)
          }
          reload()
        }}
      />

      <ConfirmSheet
        open={Boolean(pendingTrash)}
        title="移入回收站？"
        description="之后可在设置 → 回收站中随时恢复，或永久清理。"
        preview={
          pendingTrash
            ? {
                title: pendingTrash.title,
                subtitle: [formatPrice(pendingTrash.model.price), pendingTrash.model.spec]
                  .filter(Boolean)
                  .join(' · '),
                coverUrl: pendingTrash.model.coverUrl || undefined,
              }
            : undefined
        }
        confirmLabel="移入回收站"
        onConfirm={() => {
          if (pendingTrash) void confirmTrash(pendingTrash)
        }}
        onCancel={() => setPendingTrash(null)}
      />
    </div>
  )
}
